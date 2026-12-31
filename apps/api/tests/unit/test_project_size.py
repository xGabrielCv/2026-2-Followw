import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]


@pytest.mark.skipif(
    not shutil.which("powershell"), reason="utilitário local do Windows"
)
def test_limpeza_preserva_dados_e_segredos_e_remove_so_cache(tmp_path):
    script = tmp_path / "scripts/project-size.ps1"
    script.parent.mkdir()
    shutil.copyfile(ROOT / "scripts/project-size.ps1", script)
    protected = [
        ".local/pgdata/registro",
        ".local/materials/arquivo",
        ".local/cloudbeaver/workspace/conta",
        "apps/api/.env",
        "docs/HANDOFF.md",
        ".venv/Lib/site-packages/pacote/__init__.py",
    ]
    for relative in protected + [
        ".pytest_cache/temporario",
        "apps/web/.output/temporario",
        ".venv/Lib/site-packages/pacote/__pycache__/arquivo.pyc",
    ]:
        file = tmp_path / relative
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("conteudo preservado", encoding="utf-8")
    result = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(script),
            "-Clean",
        ],
        capture_output=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr.decode(errors="replace")
    assert all(
        (tmp_path / path).read_text(encoding="utf-8") == "conteudo preservado"
        for path in protected
    )
    assert not (tmp_path / ".pytest_cache").exists()
    assert not (tmp_path / "apps/web/.output").exists()
    assert not (tmp_path / ".venv/Lib/site-packages/pacote/__pycache__").exists()
    assert b"Total:" in result.stdout
    assert b"GetCompressedFileSizeW" in result.stdout


@pytest.mark.skipif(not shutil.which("compact"), reason="compressão do Windows")
def test_compressao_refaz_a_antiga_e_nao_muda_o_conteudo(tmp_path):
    script = tmp_path / "scripts/project-size.ps1"
    script.parent.mkdir()
    shutil.copyfile(ROOT / "scripts/project-size.ps1", script)
    dependencia = tmp_path / "apps/web/node_modules/pacote/index.js"
    dependencia.parent.mkdir(parents=True)
    conteudo = "".join(
        f"export const item{i} = 'texto {i % 7}';\n" for i in range(20_000)
    )
    dependencia.write_text(conteudo, encoding="utf-8")
    dado = tmp_path / ".local/pgdata/registro"
    dado.parent.mkdir(parents=True)
    dado.write_text(conteudo, encoding="utf-8")
    # a compressão antiga da pasta, que a nova ignoraria
    subprocess.run(["compact", "/C", str(dependencia)], capture_output=True, check=True)

    def em_disco() -> int:
        saida = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
            capture_output=True,
            check=True,
        ).stdout.decode(errors="replace")
        return int(re.search(r"no disco: .*?\((\d+) bytes\)", saida)[1])

    antes = em_disco()
    subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            script,
            "-Compress",
        ],
        capture_output=True,
        check=True,
    )
    assert em_disco() < antes
    assert dependencia.read_text(encoding="utf-8") == conteudo
    assert dado.read_text(encoding="utf-8") == conteudo
