"""A parada pedida pelo painel precisa sobreviver ao encerramento da própria API."""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[2]

# Uma API de mentira pede a parada e fica no ar; o script de parada derruba a árvore dela.
SERVIDOR = """
import os, sys, time
from pathlib import Path
from api import runtime_mode
raiz = Path(sys.argv[1])
runtime_mode.ROOT = raiz
(raiz / "api.pid").write_text(str(os.getpid()))
runtime_mode.request_stop()
time.sleep(60)
"""

PARADA = """
$raiz = Split-Path -Parent $PSScriptRoot
taskkill /PID (Get-Content (Join-Path $raiz 'api.pid')) /T /F | Out-Null
Set-Content (Join-Path $raiz 'terminou.txt') 1
"""


def test_supervisor_gravado_pelo_powershell_e_reconhecido(tmp_path, monkeypatch):
    from api import runtime_mode

    monkeypatch.setenv("FOLLOWW_RUNTIME_DIR", str(tmp_path))
    # Set-Content -Encoding utf8 do PowerShell 5.1 começa o arquivo com BOM
    (tmp_path / "supervisor.json").write_text(
        json.dumps({"pid": os.getpid(), "restarts": 2}), encoding="utf-8-sig"
    )
    estado = runtime_mode.status()
    assert estado["mode"] == "infinito"
    assert estado["supervisor"]["restarts"] == 2


@pytest.mark.skipif(sys.platform != "win32", reason="árvore de processos do Windows")
def test_parada_pelo_painel_termina_mesmo_derrubando_a_api(tmp_path):
    raiz = tmp_path / "pasta com espaço"
    (raiz / "scripts").mkdir(parents=True)
    (raiz / "scripts/stop.ps1").write_text(PARADA, encoding="utf-8-sig")
    servidor = subprocess.Popen(
        [sys.executable, "-c", SERVIDOR, str(raiz)],
        cwd=API,
        env={**os.environ, "FOLLOWW_RUNTIME_DIR": str(tmp_path / "runtime")},
    )
    try:
        limite = time.monotonic() + 30
        while not (raiz / "terminou.txt").exists() and time.monotonic() < limite:
            time.sleep(0.2)
        assert (raiz / "terminou.txt").exists()
        assert servidor.wait(10) != 0
    finally:
        servidor.kill()
