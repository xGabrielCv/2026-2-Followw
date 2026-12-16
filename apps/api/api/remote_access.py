"""Acesso ao Followw de desenvolvimento pelos seus outros aparelhos, pela rede Tailscale.

`tailscale serve` publica o front local em HTTPS só para os aparelhos da sua conta (nunca na
internet pública, que seria o `funnel`, nunca usado aqui). O HTTPS é o que permite notificações no
celular. Não mexe em outras publicações que a máquina já tenha.

Uso: `python -m api.remote_access [on|off|status|suspend|resume]`.
"""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from api.core.config import settings

STATE = Path(__file__).resolve().parents[3] / ".local" / "conexao.json"
PORTS = (8443, 10000, 8444)
_WINDOWS = Path("C:/Program Files/Tailscale/tailscale.exe")


class RemoteAccessError(RuntimeError):
    pass


def web_port() -> int:
    return int(os.environ.get("WEB_PORT") or load().get("web_port") or 3000)


def load() -> dict:
    try:
        value = json.loads(STATE.read_text(encoding="utf-8"))
    except OSError, ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def save(**changes) -> dict:
    value = load() | changes
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(value), encoding="utf-8")
    return value


def _binary() -> str | None:
    return shutil.which("tailscale") or (str(_WINDOWS) if _WINDOWS.exists() else None)


def _run(*args: str) -> str:
    binary = _binary()
    if binary is None:
        raise RemoteAccessError("O Tailscale não está instalado neste computador.")
    try:
        # Lista fixa de argumentos, sem shell: nada vem de fora além da porta validada.
        done = subprocess.run(
            [binary, *args], capture_output=True, text=True, timeout=25, check=False
        )
    except subprocess.TimeoutExpired:
        raise RemoteAccessError(
            "O Tailscale não respondeu. Se for o primeiro uso, habilite HTTPS e o "
            "Serve no console do Tailscale."
        ) from None
    if done.returncode:
        detail = (done.stderr or done.stdout).strip().splitlines()
        raise RemoteAccessError(detail[-1] if detail else "O Tailscale recusou.")
    return done.stdout


def _mappings() -> dict[int, str]:
    """Portas HTTPS já publicadas e para onde apontam."""
    data = json.loads(_run("serve", "status", "--json") or "{}")
    found = {}
    for address, site in (data.get("Web") or {}).items():
        port = int(address.rsplit(":", 1)[1])
        found[port] = (site.get("Handlers") or {}).get("/", {}).get("Proxy", "")
    return found


def status() -> dict:
    state = load()
    result = {
        "allowed": settings.environment != "production",
        "installed": _binary() is not None,
        "connected": False,
        "active": False,
        "url": None,
        "wanted": bool(state.get("enabled")),
        "allow_admin": bool(state.get("allow_admin")),
        "web_port": web_port(),
        "error": None,
    }
    if not result["installed"]:
        return result
    try:
        node = json.loads(_run("status", "--json"))
        result["connected"] = node.get("BackendState") == "Running"
        name = (node.get("Self") or {}).get("DNSName", "").rstrip(".")
        port = state.get("port")
        if port and _mappings().get(port) == f"http://127.0.0.1:{web_port()}":
            result["active"] = True
            result["url"] = f"https://{name}:{port}"
    except (RemoteAccessError, ValueError) as error:
        result["error"] = str(error)
    return result


def enable() -> dict:
    if settings.environment == "production":
        raise RemoteAccessError("Só existe no ambiente local.")
    target = f"http://127.0.0.1:{web_port()}"
    used = _mappings()
    saved = load().get("port")
    candidates = [saved, *PORTS] if saved else list(PORTS)
    port = next((p for p in candidates if used.get(p, target) == target), None)
    if port is None:
        raise RemoteAccessError("As portas 8443, 10000 e 8444 já estão em uso.")
    _run("serve", "--bg", f"--https={port}", target)
    save(enabled=True, port=port, web_port=web_port())
    return status()


def _unpublish() -> None:
    port = load().get("port")
    # Só desfaz o que é nosso: a porta guardada apontando para o front.
    if port and _mappings().get(port) == f"http://127.0.0.1:{web_port()}":
        _run("serve", f"--https={port}", "off")


def disable() -> dict:
    _unpublish()
    save(enabled=False)
    return status()


def suspend() -> None:
    """Ao parar o Followw: ninguém fica publicado numa porta que outro programa pode usar."""
    if load().get("enabled"):
        _unpublish()


def resume() -> str | None:
    return enable()["url"] if load().get("enabled") else None


def main() -> None:
    command = sys.argv[1] if len(sys.argv) > 1 else "status"
    try:
        if command == "on":
            print(f"Ligado: {enable()['url']}")
        elif command == "off":
            disable()
            print("Desligado.")
        elif command == "suspend":
            suspend()
        elif command == "resume":
            if url := resume():
                print(url)
        else:
            value = status()
            print(json.dumps(value, ensure_ascii=False, indent=2))
    except RemoteAccessError as error:
        print(f"Erro: {error}")
        sys.exit(1)


if __name__ == "__main__":
    main()
