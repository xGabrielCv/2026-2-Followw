"""O que a imagem da API leva e onde ela pode gravar: sem Docker, confere as receitas."""

import json
import re
from pathlib import Path

import pytest
import yaml

from api.db.seed import DATA_DIR
from api.modules.sync import sources

ROOT = Path(__file__).resolve().parents[4]
DOCKERFILE = (ROOT / "deploy/Dockerfile.api").read_text(encoding="utf-8")
COMPOSE = yaml.safe_load(
    (ROOT / "deploy/compose.production.yml").read_text(encoding="utf-8")
)["services"]


def _no_repositorio(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def test_catalogo_e_importado_antes_da_primeira_carga():
    """A imagem não leva o catálogo (ele não é versionado): sem este passo o `migrate` quebrava."""
    catalogo, migrate = COMPOSE["catalogo"], COMPOSE["migrate"]
    assert catalogo["command"] == ["python", "/app/scripts/bootstrap_data.py"]
    # baixa da internet, então precisa da rede com saída; não recebe segredo nenhum
    assert catalogo["networks"] == ["egress"] and "environment" not in catalogo
    assert catalogo["read_only"] is True and catalogo["cap_drop"] == ["ALL"]
    assert (
        migrate["depends_on"]["catalogo"]["condition"]
        == "service_completed_successfully"
    )
    ignorados = (ROOT / "deploy/Dockerfile.api.dockerignore").read_text(
        encoding="utf-8"
    )
    assert _no_repositorio(DATA_DIR) in ignorados.splitlines()


@pytest.mark.parametrize(
    "script",
    [
        ROOT / "scripts/bootstrap_data.py",
        sources.SCRIPT,
        sources.TAMBURETEI_SCRIPT,
        sources.DPO_SCRIPT,
        sources.CEBRASPE_SCRIPT,
    ],
)
def test_imagem_leva_os_coletores_que_o_painel_chama(script):
    nome = _no_repositorio(script)
    assert f"COPY {nome} ./{nome}" in DOCKERFILE


def test_tudo_que_a_sincronizacao_grava_fica_num_volume():
    api = COMPOSE["api"]
    assert api["read_only"] is True
    destinos = {volume.split(":")[1] for volume in api["volumes"]}
    for path in (
        sources.DATA,
        sources.MARKER,
        sources.CALENDAR,
        sources.PROFESSORS,
        sources.CURRICULA_MARKER,
    ):
        dentro = f"/app/{_no_repositorio(path)}"
        assert any(dentro.startswith(destino) for destino in destinos), dentro
    # a importação, a carga e a coleta diária enxergam o mesmo catálogo
    catalogo = f"catalog:/app/{_no_repositorio(DATA_DIR)}"
    for servico in ("catalogo", "migrate", "api"):
        assert catalogo in COMPOSE[servico]["volumes"], servico


def test_imagem_do_site_leva_o_que_ele_importa_de_fora_da_pasta():
    """O calendário oficial mora no pacote do Python: sem copiá-lo, o build do site quebrava."""
    receita = (ROOT / "deploy/Dockerfile.web").read_text(encoding="utf-8")
    tsconfig = (ROOT / "apps/web/tsconfig.json").read_text(encoding="utf-8")
    de_fora = re.findall(r'"\.\./\.\./([^"]+)"', tsconfig)
    assert de_fora
    for nome in de_fora:
        assert f"COPY {nome} /app/{nome}" in receita


def test_imagem_do_front_leva_as_correcoes_de_dependencia_antes_de_instalar():
    """Sem elas o `bun install` para no meio e a imagem nem compila."""
    pacote = json.loads((ROOT / "apps/web/package.json").read_text(encoding="utf-8"))
    receita = (ROOT / "deploy/Dockerfile.web").read_text(encoding="utf-8")
    antes_de_instalar = receita.split("RUN bun install")[0]
    correcoes = pacote["patchedDependencies"].values()
    assert correcoes
    for arquivo in correcoes:
        assert (ROOT / "apps/web" / arquivo).is_file()
        pasta = Path(arquivo).parent.as_posix()
        assert f"COPY apps/web/{pasta} ./{pasta}" in antes_de_instalar
