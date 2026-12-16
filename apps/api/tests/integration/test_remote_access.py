"""Acesso por outros aparelhos: só o próprio computador administra, e nada alheio é desfeito."""

import importlib.util
import json
import pathlib

import pytest

from api import remote_access

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles

BASE = "/admin/api/remote-access"
OUTRO = {"X-Forwarded-For": "100.64.0.7"}


@pytest.fixture
def tailscale(tmp_path, monkeypatch):
    """Um Tailscale de mentira, já com outra publicação da pessoa na porta 8443."""
    published = {8443: "http://127.0.0.1:8085"}

    def run(*args):
        if args[0] == "status":
            return json.dumps(
                {"BackendState": "Running", "Self": {"DNSName": "pc.exemplo.ts.net."}}
            )
        if args[:2] == ("serve", "status"):
            return json.dumps(
                {
                    "Web": {
                        f"pc.exemplo.ts.net:{port}": {
                            "Handlers": {"/": {"Proxy": target}}
                        }
                        for port, target in published.items()
                    }
                }
            )
        if args[-1] == "off":
            del published[int(args[1].split("=")[1])]
        else:
            published[int(args[2].split("=")[1])] = args[3]
        return ""

    monkeypatch.setattr(remote_access, "STATE", tmp_path / "conexao.json")
    monkeypatch.setattr(remote_access, "_run", run)
    monkeypatch.setattr(remote_access, "_binary", lambda: "tailscale")
    monkeypatch.delenv("WEB_PORT", raising=False)
    return published


def test_usa_porta_livre_e_so_desfaz_a_propria(tailscale):
    assert remote_access.enable()["url"] == "https://pc.exemplo.ts.net:10000"
    remote_access.disable()
    assert tailscale == {8443: "http://127.0.0.1:8085"}


def test_parar_o_app_tira_a_publicacao_e_subir_devolve(tailscale):
    remote_access.enable()
    remote_access.suspend()
    assert 10000 not in tailscale
    assert remote_access.resume().endswith(":10000")


def test_painel_fica_bloqueado_para_outros_aparelhos(tailscale, roles):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    assert client.get(BASE, headers=HEADERS | OUTRO).status_code == 403
    assert client.get("/admin", headers=OUTRO).status_code == 403
    assert client.get(BASE, headers=HEADERS).status_code == 200
    remote_access.save(allow_admin=True)
    assert client.get(BASE, headers=HEADERS | OUTRO).status_code == 200
    body = {"enabled": True, "allow_admin": True}
    assert client.put(BASE, json=body, headers=HEADERS | OUTRO).status_code == 403


def test_so_o_dono_liga_o_acesso(tailscale, roles):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    body = {"enabled": True}
    assert client.put(BASE, json=body, headers=HEADERS).status_code == 403
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    assert client.put(BASE, json=body, headers=HEADERS).json()["active"] is True
