"""O vigia do run.ps1: fechar a aba encerra o app, e só o app."""

import json
import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
pytestmark = pytest.mark.skipif(
    not shutil.which("powershell"), reason="inicializador Windows"
)


def vivo(pid: int) -> bool:
    saida = subprocess.run(
        ["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, check=False
    ).stdout
    return str(pid).encode() in saida


def espera(condicao, segundos: float = 30) -> bool:
    limite = time.monotonic() + segundos
    while time.monotonic() < limite:
        if condicao():
            return True
        time.sleep(0.2)
    return False


@pytest.fixture
def projeto(tmp_path):
    """Cópia isolada: o vigia nunca enxerga o banco nem a conexão do projeto de verdade."""
    (tmp_path / "scripts").mkdir()
    shutil.copy(ROOT / "scripts/run-guard.ps1", tmp_path / "scripts")
    ping = Path(os.environ["SYSTEMROOT"]) / "System32/PING.EXE"
    for nome in ("uv.exe", "navegador.exe"):
        shutil.copy(ping, tmp_path / nome)
    return tmp_path


def sobe(projeto: Path, **ambiente: str) -> tuple[subprocess.Popen, dict]:
    """Um run.ps1 de mentira: abre o vigia, um processo do app e o navegador."""
    script = projeto / "scripts/run-falso.ps1"
    script.write_text(
        f"""
$abre = {{ param($nome) Start-Process "{projeto}\\$nome" -WindowStyle Hidden -PassThru -ArgumentList '-n','120','127.0.0.1' }}
$vigia = Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','"{projeto}\\scripts\\run-guard.ps1"','-Owner',$PID
$app = & $abre 'uv.exe'
$navegador = & $abre 'navegador.exe'
@{{ vigia = $vigia.Id; app = $app.Id; navegador = $navegador.Id }} | ConvertTo-Json | Set-Content "{projeto}\\novo.json"
Move-Item "{projeto}\\novo.json" "{projeto}\\pids.json"
Start-Sleep 120
""",
        encoding="utf-8-sig",
    )
    dono = subprocess.Popen(
        [
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(script),
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env={**os.environ, **ambiente},
    )
    assert espera((projeto / "pids.json").exists)
    return dono, json.loads((projeto / "pids.json").read_text(encoding="utf-8-sig"))


def test_fechar_a_aba_encerra_o_app_e_preserva_o_navegador(projeto):
    dono, pids = sobe(projeto)
    try:
        # o vigia só vale depois de estar olhando para o dono
        time.sleep(2)
        assert vivo(pids["app"])
        dono.kill()
        assert espera(lambda: not vivo(pids["app"]))
        assert espera(lambda: not vivo(pids["vigia"]))
        assert vivo(pids["navegador"])
    finally:
        dono.kill()
        for pid in pids.values():
            subprocess.run(
                ["taskkill", "/PID", str(pid), "/F"], capture_output=True, check=False
            )


@pytest.mark.parametrize("supervisor_vivo", [True, False])
def test_no_modo_24_7_o_banco_so_para_se_o_supervisor_tambem_morreu(
    projeto, supervisor_vivo
):
    morto = subprocess.Popen(["cmd", "/c", "exit"])
    morto.wait()
    local = projeto / ".local"
    (local / "runtime").mkdir(parents=True)
    (local / "runtime/supervisor.json").write_text(
        json.dumps({"pid": os.getpid() if supervisor_vivo else morto.pid})
    )
    (local / "pgdata").mkdir()
    (local / "pgdata/postmaster.pid").write_text("1")
    (local / "pgsql/bin").mkdir(parents=True)
    # um pg_ctl de mentira anota que foi chamado
    marca = local / "parou.txt"
    (local / "pgsql/bin/pg_ctl.cmd").write_text(f'@echo %* > "{marca}"\r\n')
    dono, pids = sobe(projeto, FOLLOWW_RUN_MODE="infinito")
    try:
        time.sleep(2)
        dono.kill()
        assert espera(lambda: not vivo(pids["vigia"]))
        assert not vivo(pids["app"])
        assert marca.exists() is not supervisor_vivo
    finally:
        dono.kill()
        for pid in pids.values():
            subprocess.run(
                ["taskkill", "/PID", str(pid), "/F"], capture_output=True, check=False
            )


def test_inicializador_abre_o_vigia_antes_dos_servicos_e_a_parada_o_encerra():
    run = (ROOT / "scripts/run.ps1").read_text(encoding="utf-8-sig")
    assert run.index("'run-guard.ps1'") < run.index("$courier = Start-Process")
    assert r"run-guard\.ps1" in (ROOT / "scripts/stop.ps1").read_text(
        encoding="utf-8-sig"
    )
