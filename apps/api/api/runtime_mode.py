"""Como o Followw está rodando (normal ou 24/7) e o pedido de parada vindo do painel.

O supervisor 24/7 (`scripts/linux/infinito.sh` ou `scripts/infinito.ps1`) grava o próprio estado em
`.local/runtime/supervisor.json` e olha o arquivo `parar`: quando ele aparece, encerra web, API e
banco e não reinicia. Sem supervisor, a parada chama o script de parada da plataforma, fora da API.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psutil

ROOT = Path(__file__).resolve().parents[3]
_WINDOWS = sys.platform == "win32"
# CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW. Com DETACHED_PROCESS o PowerShell sai com
# código 0 sem executar nada.
_WINDOWS_FLAGS = 0x00000200 | 0x08000000


def runtime_dir() -> Path:
    override = os.environ.get("FOLLOWW_RUNTIME_DIR", "").strip()
    return Path(override) if override else ROOT / ".local" / "runtime"


def _supervisor() -> dict[str, Any] | None:
    try:
        # O PowerShell grava com BOM.
        data = json.loads(
            (runtime_dir() / "supervisor.json").read_text(encoding="utf-8-sig")
        )
    except OSError, ValueError:
        return None
    if not isinstance(data, dict):
        return None
    pid = data.get("pid")
    alive = isinstance(pid, int) and pid > 0 and psutil.pid_exists(pid)
    return {
        "pid": pid if isinstance(pid, int) else None,
        "alive": alive,
        "started_at": data.get("started_at"),
        "restarts": data.get("restarts")
        if isinstance(data.get("restarts"), int)
        else 0,
        "last_exit_code": data.get("last_exit_code"),
        "last_restart_at": data.get("last_restart_at"),
        "platform": data.get("platform"),
    }


def in_container() -> bool:
    return Path("/.dockerenv").exists()


def status() -> dict[str, Any]:
    supervisor = _supervisor()
    if supervisor and supervisor["alive"]:
        mode = "infinito"
    elif in_container():
        mode = "conteiner"
    else:
        mode = "normal"
    started = datetime.fromtimestamp(psutil.Process(os.getpid()).create_time(), UTC)
    return {
        "mode": mode,
        "supervisor": supervisor if supervisor and supervisor["alive"] else None,
        "platform": "windows" if _WINDOWS else sys.platform,
        "process_started_at": started.isoformat(timespec="seconds"),
        "stop_requested": (runtime_dir() / "parar").exists(),
        "can_stop": mode != "conteiner",
    }


def _stop_command() -> list[str]:
    if _WINDOWS:
        # O `start` deixa a parada fora da árvore da API, que ela mesma encerra (taskkill /T).
        # Caminho relativo ao cwd: o cmd interpretaria um "&" no nome da pasta.
        return [
            "cmd",
            "/c",
            "start",
            "",
            "/b",
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            r"scripts\stop.ps1",
        ]
    return ["bash", str(ROOT / "scripts" / "linux" / "stop.sh")]


def request_stop() -> str:
    """Marca a parada; o supervisor (se houver) encerra tudo. Devolve quem vai parar."""
    folder = runtime_dir()
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "parar").write_text(datetime.now(UTC).isoformat(), encoding="utf-8")
    supervisor = _supervisor()
    if supervisor and supervisor["alive"]:
        return "supervisor"
    # Sem supervisor: o script de parada roda fora da árvore da API, que ele mesmo encerra.
    subprocess.Popen(
        _stop_command(),
        cwd=ROOT,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=_WINDOWS_FLAGS if _WINDOWS else 0,
        start_new_session=not _WINDOWS,
        close_fds=True,
    )
    return "script"
