"""Painel do monitor de vagas: permissões, auditoria, apagar ao fechar e simulação."""

import importlib.util
import json
import pathlib
from datetime import UTC, datetime, timedelta

import pytest

from api.db.models import Classroom, SeatAlert, Subject

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles

BASE = "/admin/api/seat-monitor"
CODE = {"X-Followw-Seat-Alert": "a" * 64}


def como(client, cookies):
    client.cookies.clear()
    client.cookies.update(cookies)


@pytest.fixture
def painel(roles, database, async_database, monkeypatch):
    from api.main import app
    from api.modules.seat_monitor import admin, monitor
    from api.modules.seat_monitor.courier import get_courier

    class Carteiro:
        def __init__(self):
            self.enviados: list[dict] = []

        async def keys(self):
            return {"sealing": "s", "vapid": "v"}

        async def deliver(self, ticket, message, ttl=900):
            self.enviados.append(message)
            return "sent"

    carteiro = Carteiro()
    app.dependency_overrides[get_courier] = lambda: carteiro
    monkeypatch.setattr(admin, "get_courier", lambda: carteiro)
    monkeypatch.setattr(monitor, "get_courier", lambda: carteiro)
    monkeypatch.setattr(monitor, "async_session", async_database)
    with database.begin() as session:
        session.add(Subject(code="FGA0001", name="Cálculo Um", unit_id=673))
        session.flush()
        session.add(
            Classroom(
                subject_code="FGA0001",
                number="01",
                semester="2026.2",
                vacancies=40,
                occupied=40,
            )
        )
    client, cookies, _ = roles
    return client, cookies, database, carteiro


def test_moderador_nao_ve_nem_configura(painel):
    client, cookies, *_ = painel
    como(client, cookies["moderator"])
    assert client.get(BASE, headers=HEADERS).status_code == 403
    assert client.put(f"{BASE}/settings", json={}, headers=HEADERS).status_code == 403
    assert client.post(f"{BASE}/purge", headers=HEADERS).status_code == 403


def test_simulacao_avisa_e_fechar_o_periodo_apaga_os_cadastros(painel):
    client, cookies, database, _ = painel
    como(client, cookies["owner"])
    teste = {"semester": "2026.2", "test_mode": True, "silence_minutes": 0}
    assert (
        client.put(f"{BASE}/settings", json=teste, headers=HEADERS).status_code == 200
    )
    client.cookies.clear()
    cadastro = {
        "ticket": "t" * 200,
        "targets": [{"code": "FGA0001", "number": "01"}],
    }
    assert (
        client.post("/seat-monitor/alerts", json=cadastro, headers=CODE).status_code
        == 201
    )
    como(client, cookies["owner"])
    resposta = client.post(
        f"{BASE}/simulate",
        json={"code": "FGA0001", "number": "01"},
        headers=HEADERS,
    )
    assert resposta.json() == {"result": "ran", "opened": 1, "sent": 1}, resposta.text
    visao = client.get(BASE, headers=HEADERS).json()
    assert visao["alerts"] == 1
    # só números: o painel nunca recebe verificador nem endereço lacrado
    assert "t" * 100 not in json.dumps(visao)
    now = datetime.now(UTC)
    fechado = {
        "semester": "2026.2",
        "starts_at": (now + timedelta(days=30)).isoformat(),
        "ends_at": (now + timedelta(days=35)).isoformat(),
    }
    assert (
        client.put(f"{BASE}/settings", json=fechado, headers=HEADERS).status_code == 200
    )
    with database() as session:
        assert session.query(SeatAlert).count() == 0
    acoes = [
        item["action"]
        for item in client.get("/admin/api/log", headers=HEADERS).json()["items"]
    ]
    assert {"seat_monitor.settings", "seat_monitor.simulate"} <= set(acoes)


def test_simulacao_exige_o_modo_de_teste(painel):
    client, cookies, *_ = painel
    como(client, cookies["owner"])
    resposta = client.post(
        f"{BASE}/simulate",
        json={"code": "FGA0001", "number": "01"},
        headers=HEADERS,
    )
    assert resposta.status_code == 409
