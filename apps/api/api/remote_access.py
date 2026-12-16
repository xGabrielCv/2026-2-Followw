"""Acesso ao Followw de desenvolvimento pelos seus outros aparelhos, pela rede Tailscale.

`tailscale serve` publica o front local em HTTPS só para os aparelhos da sua conta (nunca na
internet pública, que seria o `funnel`, nunca usado aqui). O HTTPS é o que permite notificações no
celular. Não mexe em outras publicações que a máquina já tenha.

Tudo é controlado pelo painel do admin. `python -m api.remote_access [on|off|status]` é o atalho
para quem prefere o terminal; `suspend` e `resume` acompanham o parar e o subir do app.
"""

import asyncio
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
from datetime import UTC, datetime, timedelta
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


def _listening(port: int) -> bool:
    with socket.socket() as probe:
        probe.settimeout(0.5)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def _expired(state: dict) -> bool:
    until = state.get("expires_at")
    return bool(until) and datetime.fromisoformat(until) <= datetime.now(UTC)


def status() -> dict:
    state = load()
    result = {
        "allowed": settings.environment != "production",
        "installed": _binary() is not None,
        "connected": False,
        "https": False,
        "app_running": _listening(web_port()),
        "active": False,
        "url": None,
        "port": state.get("port"),
        "expires_at": state.get("expires_at"),
        "wanted": bool(state.get("enabled")),
        "allow_admin": bool(state.get("allow_admin")),
        "web_port": web_port(),
        "devices": [],
        "others": [],
        "error": None,
    }
    if not result["installed"]:
        return result
    try:
        node = json.loads(_run("status", "--json"))
        result["connected"] = node.get("BackendState") == "Running"
        result["https"] = bool(node.get("CertDomains"))
        name = (node.get("Self") or {}).get("DNSName", "").rstrip(".")
        # Aparelhos da própria pessoa, só para ela conferir quem consegue abrir.
        result["devices"] = sorted(
            (
                {
                    "name": peer.get("HostName", ""),
                    "system": peer.get("OS", ""),
                    "online": bool(peer.get("Online")),
                }
                for peer in (node.get("Peer") or {}).values()
            ),
            key=lambda item: (not item["online"], item["name"].lower()),
        )
        mappings = _mappings()
        target = f"http://127.0.0.1:{web_port()}"
        port = state.get("port")
        if port and mappings.get(port) == target:
            result["active"] = True
            result["url"] = f"https://{name}:{port}"
        result["others"] = sorted(p for p, to in mappings.items() if to != target)
    except (RemoteAccessError, ValueError) as error:
        result["error"] = str(error)
    return result


def _pick(used: dict[int, str], target: str, wanted: int | None, fresh: bool) -> int:
    if wanted is not None:
        if used.get(wanted, target) != target:
            raise RemoteAccessError(f"A porta {wanted} já está em uso.")
        return wanted
    saved = load().get("port")
    if fresh:
        # Endereço novo de verdade: outra porta, sorteada.
        while True:
            port = 10001 + secrets.randbelow(999)
            if port not in used and port != saved:
                return port
    candidates = [saved, *PORTS] if saved else list(PORTS)
    port = next((p for p in candidates if used.get(p, target) == target), None)
    if port is None:
        raise RemoteAccessError("As portas 8443, 10000 e 8444 já estão em uso.")
    return port


def enable(
    *, port: int | None = None, hours: int | None = None, fresh: bool = False
) -> dict:
    """Publica o app. `hours` cria um acesso temporário; `fresh` troca o endereço."""
    if settings.environment == "production":
        raise RemoteAccessError("Só existe no ambiente local.")
    target = f"http://127.0.0.1:{web_port()}"
    chosen = _pick(_mappings(), target, port, fresh)
    _run("serve", "--bg", f"--https={chosen}", target)
    if chosen != load().get("port"):
        _unpublish()
    until = datetime.now(UTC) + timedelta(hours=hours) if hours else None
    save(
        enabled=True,
        port=chosen,
        web_port=web_port(),
        expires_at=until.isoformat() if until else None,
    )
    return status()


def _unpublish() -> None:
    port = load().get("port")
    # Só desfaz o que é nosso: a porta guardada apontando para o front.
    if port and _mappings().get(port) == f"http://127.0.0.1:{web_port()}":
        _run("serve", f"--https={port}", "off")


def disable() -> dict:
    _unpublish()
    save(enabled=False, expires_at=None)
    return status()


def suspend() -> None:
    """Ao parar o Followw: ninguém fica publicado numa porta que outro programa pode usar."""
    if load().get("enabled"):
        _unpublish()


def resume() -> str | None:
    """Ao subir: volta o que estava ligado, se o prazo não venceu."""
    state = load()
    if not state.get("enabled"):
        return None
    if _expired(state):
        disable()
        return None
    target = f"http://127.0.0.1:{web_port()}"
    port = _pick(_mappings(), target, None, False)
    _run("serve", "--bg", f"--https={port}", target)
    save(port=port, web_port=web_port())
    return status()["url"]


async def expiry_loop(tick: float = 30) -> None:
    """Desliga o acesso temporário quando o prazo acaba."""
    while True:
        await asyncio.sleep(tick)
        state = load()
        if state.get("enabled") and _expired(state):
            try:
                await asyncio.to_thread(disable)
            except RemoteAccessError, ValueError, OSError:
                continue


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
