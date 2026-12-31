"""Ambiente local no Windows: abrir o Followw junto com o computador.

Grava um atalho na pasta Inicializar da própria pessoa; desligar apaga o arquivo.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RUN = r".\scripts\run.ps1 -NoBrowser -SkipDataUpdate"


def _file() -> Path | None:
    appdata = os.environ.get("APPDATA")
    if sys.platform != "win32" or not appdata:
        return None
    return Path(appdata, "Microsoft/Windows/Start Menu/Programs/Startup/Followw.cmd")


def script() -> str:
    # Uma aba no Windows Terminal; sem ele, uma janela do PowerShell. Fechar encerra tudo.
    pane = f'powershell -NoExit -ExecutionPolicy Bypass -Command "{RUN}"'
    return "\r\n".join(
        [
            "@echo off",
            "chcp 65001 >nul",
            f'cd /d "{ROOT}"',
            # O cmd acha o `wt` no PATH e nem sempre consegue abri-lo só pelo nome.
            'set "WT="',
            'for /f "delims=" %%i in (\'where wt 2^>nul\') do if not defined WT set "WT=%%i"',
            "if defined WT (",
            f'  "%WT%" -w dev-hub new-tab --title Followw -d "{ROOT}" ' + pane,
            ") else (",
            f'  start "Followw" {pane}',
            ")",
            "",
        ]
    )


def status() -> dict:
    path = _file()
    return {
        "supported": path is not None,
        "enabled": bool(path and path.exists()),
        "path": str(path) if path else None,
    }


def change(enabled: bool) -> dict:
    path = _file()
    if path is not None:
        if enabled:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(script().encode("utf-8"))
        else:
            path.unlink(missing_ok=True)
    return status()
