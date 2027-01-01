"""Acesso por outros aparelhos: só o próprio computador administra, e nada alheio é desfeito."""

import importlib.util
import json
import os
import pathlib
import subprocess

import pytest

from api import remote_access, trial_devices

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


def test_endereco_novo_troca_a_porta_e_solta_a_anterior(tailscale):
    antes = remote_access.enable()["url"]
    depois = remote_access.enable(fresh=True)["url"]
    assert depois != antes
    assert len(tailscale) == 2 and tailscale[8443] == "http://127.0.0.1:8085"


def test_porta_de_outro_programa_e_recusada(tailscale):
    with pytest.raises(remote_access.RemoteAccessError):
        remote_access.enable(port=8443)


def test_acesso_temporario_vence_e_nao_volta(tailscale):
    remote_access.enable(hours=1)
    assert remote_access.load()["expires_at"]
    remote_access.save(expires_at="2000-01-01T00:00:00+00:00")
    assert remote_access.resume() is None
    assert remote_access.load()["enabled"] is False
    assert tailscale == {8443: "http://127.0.0.1:8085"}


def test_inicio_junto_com_o_windows_cria_e_apaga_o_atalho(tmp_path, monkeypatch):
    from api import autostart

    monkeypatch.setattr(autostart.sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path))
    assert autostart.change(True)["enabled"] is True
    atalho = next(tmp_path.rglob("Followw.cmd")).read_text(encoding="utf-8")
    assert "run.ps1 -NoBrowser" in atalho
    assert autostart.change(False)["enabled"] is False


@pytest.mark.skipif(os.name != "nt", reason="arquivo .cmd do Windows")
def test_atalho_abre_o_terminal_pelo_caminho_completo(tmp_path, monkeypatch):
    from api import autostart

    pasta = tmp_path / "pasta com espaço"
    pasta.mkdir()
    terminal = tmp_path / "bin"
    terminal.mkdir()
    # um Terminal de mentira anota como foi chamado
    (terminal / "wt.cmd").write_text(f'@echo %~f0 %* > "{tmp_path}\\chamada.txt"\r\n')
    monkeypatch.setattr(autostart, "ROOT", pasta)
    atalho = tmp_path / "Followw.cmd"
    atalho.write_bytes(autostart.script().encode("utf-8"))
    subprocess.run(
        ["cmd", "/c", str(atalho)],
        env={**os.environ, "PATH": f"{terminal};{os.environ['SYSTEMROOT']}\\System32"},
        capture_output=True,
        timeout=30,
        check=False,
    )
    chamada = (tmp_path / "chamada.txt").read_text(encoding="utf-8", errors="replace")
    assert chamada.lower().startswith(str(terminal / "wt.cmd").lower())
    assert "-w dev-hub new-tab --title Followw" in chamada
    assert "run.ps1 -NoBrowser" in chamada
    # pelo nome só, o cmd responde "não é reconhecido" quando o wt é um atalho da loja
    assert "  wt " not in atalho.read_text(encoding="utf-8")


def test_aviso_de_teste_chega_aos_aparelhos_que_aceitaram(tailscale, roles):
    from api.main import app
    from api.modules.seat_monitor.courier import get_courier

    enviados = []

    class Carteiro:
        async def deliver(self, ticket, message, ttl=900):
            enviados.append((ticket, message["title"]))
            return "sent" if ticket.startswith("a") else "gone"

    app.dependency_overrides[get_courier] = lambda: Carteiro()
    trial_devices.clear()
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    assert client.post(f"{BASE}/notify", json={}, headers=HEADERS).status_code == 409
    for letra in ("a", "b"):
        body = {"ticket": letra * 200}
        assert client.post("/seat-monitor/devices", json=body).status_code == 200
    result = client.post(f"{BASE}/notify", json={}, headers=HEADERS).json()
    assert result == {"devices": 2, "sent": 1}
    assert trial_devices.count() == 1 and len(enviados) == 2
    assert client.delete(f"{BASE}/devices", headers=HEADERS).status_code == 200
    assert trial_devices.count() == 0
    acoes = [
        item["action"]
        for item in client.get("/admin/api/log", headers=HEADERS).json()["items"]
    ]
    assert {"remote_access.notify", "remote_access.devices_cleared"} <= set(acoes)


def test_pagina_inicial_e_tamanho_saem_do_painel_para_o_app(roles):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    padrao = client.get("/public/config").json()["entry"]
    assert padrao == {
        "anonymous_page": "/mais",
        "logged_page": "/",
        "ui_scale_auto": 90,
        "ui_scale_mobile": 85,
        "ui_scale_desktop": 100,
        "dpo_preliminar_padrao": "incluir",
        "home_summer_countdown": "desligado",
        "home_hidden": [],
        "community_campus": "meu",
        "wrapped_period": "auto",
        "wrapped_opens": "98%",
        "wrapped_closes": "10%",
    }
    novo = {
        "anonymous_page": "/ru",
        "logged_page": "/turmas",
        "ui_scale_auto": 88,
        "ui_scale_mobile": 80,
        "ui_scale_desktop": 104,
        "dpo_preliminar_padrao": "incluir",
        "home_summer_countdown": "turmas",
        "home_hidden": ["desempenho", "ru"],
        "community_campus": "todos",
        "wrapped_period": "2026.2",
        "wrapped_opens": "98%",
        "wrapped_closes": "2027-03-25",
    }
    assert (
        client.put("/admin/api/app-entry", json=novo, headers=HEADERS).status_code
        == 200
    )
    assert client.get("/public/config").json()["entry"] == novo
    # a agenda do dia não se esconde, e a mesma seção não entra duas vezes
    assert (
        client.put(
            "/admin/api/app-entry",
            json=novo | {"home_hidden": ["agenda"]},
            headers=HEADERS,
        ).status_code
        == 422
    )
    repetido = client.put(
        "/admin/api/app-entry",
        json=novo | {"home_hidden": ["ru", "ru"]},
        headers=HEADERS,
    )
    assert repetido.json()["home_hidden"] == ["ru"]
    periodo_invalido = novo | {"wrapped_period": "ano passado"}
    assert (
        client.put(
            "/admin/api/app-entry", json=periodo_invalido, headers=HEADERS
        ).status_code
        == 422
    )
    for valido in ("98%@2026.2", "10%@2027.1", "50%@2026.4"):
        assert (
            client.put(
                "/admin/api/app-entry",
                json=novo | {"wrapped_opens": valido, "wrapped_closes": valido},
                headers=HEADERS,
            ).status_code
            == 200
        ), valido
    client.put("/admin/api/app-entry", json=novo, headers=HEADERS)
    for invalido in (
        "logo",
        "101%",
        "2026-02-31",
        "10 %",
        "98%@26.2",
        "98%@",
        "@2026.2",
    ):
        for campo in ("wrapped_opens", "wrapped_closes"):
            assert (
                client.put(
                    "/admin/api/app-entry",
                    json=novo | {campo: invalido},
                    headers=HEADERS,
                ).status_code
                == 422
            ), (campo, invalido)
    errado = novo | {"anonymous_page": "/perfil"}
    assert (
        client.put("/admin/api/app-entry", json=errado, headers=HEADERS).status_code
        == 422
    )
    assert (
        client.put(
            "/admin/api/flags/graduation_notice",
            json={"enabled": False},
            headers=HEADERS,
        ).status_code
        == 200
    )
    assert client.get("/public/config").json()["flags"]["graduation_notice"] is False


def test_admin_salva_so_a_janela_anual_do_wrapped(roles):
    client, cookies, _ = roles
    path = "/admin/api/app-entry/wrapped"
    config = {"wrapped_period": "2026", "wrapped_opens": "98%", "wrapped_closes": "10%"}
    client.cookies.update(cookies["moderator"])
    assert client.put(path, json=config, headers=HEADERS).status_code == 403
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])

    custom = client.get("/public/config").json()["entry"] | {"ui_scale_auto": 95}
    assert (
        client.put("/admin/api/app-entry", json=custom, headers=HEADERS).status_code
        == 200
    )
    for invalid in (
        config | {"wrapped_period": "2026.2"},
        config | {"wrapped_opens": "2026-12-31", "wrapped_closes": "2026-12-01"},
        config | {"wrapped_opens": "2026-02-30"},
        config | {"ui_scale_auto": 75},
    ):
        assert client.put(path, json=invalid, headers=HEADERS).status_code == 422
    assert client.put(path, json=config, headers=HEADERS).status_code == 200
    public = client.get("/public/config").json()
    assert public["entry"] == custom | config
    assert public["flags"]["wrapped_preload"] is True
