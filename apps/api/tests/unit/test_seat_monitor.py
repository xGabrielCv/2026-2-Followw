"""Monitor de vagas: lacre, Web Push, ciclo de coleta, privacidade e limpeza."""

import asyncio
import json
import os
import secrets
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text

from api.db.models import Classroom, SeatAlert, SeatState, Subject, SystemText
from api.modules.seat_monitor import monitor
from api.modules.seat_monitor.courier import get_courier
from api.modules.seat_monitor.monitor import Seats
from courier import crypto
from courier.app import create_app

ENDPOINT = "https://fcm.googleapis.com/fcm/send/aparelho-do-teste"


def _subscription():
    receiver = ec.generate_private_key(ec.SECP256R1())
    return receiver, {
        "endpoint": ENDPOINT,
        "p256dh": crypto.b64(crypto.public_bytes(receiver)),
        "auth": crypto.b64(secrets.token_bytes(16)),
    }


def _seal(sealing_public: str, subscription: dict) -> str:
    """O mesmo que o navegador faz com o WebCrypto."""
    sender = ec.generate_private_key(ec.SECP256R1())
    shared = sender.exchange(
        ec.ECDH(),
        ec.EllipticCurvePublicKey.from_encoded_point(
            ec.SECP256R1(), crypto.unb64(sealing_public)
        ),
    )
    key = HKDF(hashes.SHA256(), 32, salt=None, info=crypto.TICKET_INFO).derive(shared)
    iv = os.urandom(12)
    body = AESGCM(key).encrypt(iv, json.dumps(subscription).encode(), None)
    return crypto.b64(crypto.public_bytes(sender) + iv + body)


def test_web_push_segue_o_exemplo_da_rfc_8291():
    private = ec.derive_private_key(
        int.from_bytes(crypto.unb64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")),
        ec.SECP256R1(),
    )
    body = crypto.encrypt_payload(
        b"When I grow up, I want to be a watermelon",
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        "BTBZMqHH6r4Tts7J_aSIgg",
        sender=private,
        salt=crypto.unb64("DGv6ra1nlYgDCS1FRnbzlw"),
    )
    assert crypto.b64(body) == (
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vC"
        "YLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXL"
        "WyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )


def test_carteiro_entrega_so_com_a_senha_e_so_para_servicos_de_push(tmp_path):
    sent: list[httpx.Request] = []

    def push(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(201)

    app = create_app(tmp_path, transport=httpx.MockTransport(push))
    token = (tmp_path / "token").read_text()
    _, subscription = _subscription()
    with TestClient(app) as client:
        keys = client.get("/keys").json()
        ticket = _seal(keys["sealing"], subscription)
        body = {"ticket": ticket, "message": {"title": "Vaga"}}
        assert client.post("/deliver", json=body).status_code == 401
        headers = {"X-Courier-Token": token}
        assert client.post("/deliver", json=body, headers=headers).json() == {
            "status": "sent"
        }
        other = dict(subscription, endpoint="https://intranet.invalid/x")
        body["ticket"] = _seal(keys["sealing"], other)
        assert client.post("/deliver", json=body, headers=headers).json() == {
            "status": "gone"
        }
    assert len(sent) == 1
    assert str(sent[0].url) == ENDPOINT
    assert sent[0].headers["content-encoding"] == "aes128gcm"
    assert b"Vaga" not in sent[0].content


class FakeCourier:
    def __init__(self, result: str = "sent"):
        self.result = result
        self.messages: list[dict] = []

    async def keys(self):
        return {"sealing": "s", "vapid": "v"}

    async def deliver(self, ticket, message, ttl=900):
        self.messages.append(message)
        return self.result


class FakeSource:
    def __init__(self):
        self.seats: dict[tuple[str, str], Seats] = {}

    async def observe(self, units, semester):
        return dict(self.seats), 0


@pytest.fixture
def cenario(client, database, async_database, monkeypatch):
    from api.main import app

    courier = FakeCourier()
    app.dependency_overrides[get_courier] = lambda: courier
    monkeypatch.setattr(monitor, "async_session", async_database)
    monkeypatch.setattr(monitor, "CONFIRM_AFTER", 0)
    now = datetime.now(UTC)

    def configure(**changes):
        values = {
            "semester": "2026.2",
            "starts_at": (now - timedelta(days=1)).isoformat(),
            "ends_at": (now + timedelta(days=4)).isoformat(),
            "silence_minutes": 0,
        } | changes
        with database.begin() as session:
            session.merge(SystemText(key="seat_monitor", value=json.dumps(values)))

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
    configure()
    source = FakeSource()

    def cycle():
        return asyncio.run(
            monitor.run_cycle(force=True, source=source, courier=courier)
        )

    return client, database, courier, source, cycle, configure


def _register(client, code: str, ticket: str = "t" * 200):
    return client.post(
        "/seat-monitor/alerts",
        json={"ticket": ticket, "targets": [{"code": "FGA0001", "number": "01"}]},
        headers={"X-Followw-Seat-Alert": code},
    )


def test_um_aviso_por_abertura_inclusive_partindo_de_turma_acima_da_capacidade(cenario):
    client, _database, courier, source, cycle, _ = cenario
    assert _register(client, secrets.token_hex(32)).status_code == 201
    key = ("FGA0001", "01")
    source.seats = {key: Seats(40, 43)}
    assert cycle() == "ran"
    assert courier.messages == []
    source.seats = {key: Seats(40, 39)}
    cycle()
    cycle()
    assert [m["title"] for m in courier.messages] == ["Vaga aberta: FGA0001 turma 01"]
    source.seats = {key: Seats(40, 40)}
    cycle()
    source.seats = {key: Seats(40, 38)}
    cycle()
    assert len(courier.messages) == 2


def test_o_banco_nao_guarda_codigo_endereco_nem_origem(cenario):
    client, database, *_ = cenario
    code = secrets.token_hex(32)
    keys_dir_ticket = _seal(
        crypto.b64(crypto.public_bytes(ec.generate_private_key(ec.SECP256R1()))),
        _subscription()[1],
    )
    assert _register(client, code, keys_dir_ticket).status_code == 201
    with database() as session:
        dump = " ".join(
            str(row)
            for table in ("seat_alerts", "seat_targets", "seat_status")
            for row in session.execute(text(f"SELECT * FROM {table}"))
        )
        columns = set(
            session.scalars(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name LIKE 'seat\\_%'"
                )
            )
        )
    assert code not in dump
    assert "fcm.googleapis.com" not in dump
    assert "testclient" not in dump
    assert not columns & {"ip", "endpoint", "user_agent", "registration", "p256dh"}


def test_so_quem_tem_o_codigo_ve_e_apaga(cenario):
    client, _database, *_ = cenario
    code = secrets.token_hex(32)
    _register(client, code)
    other = {"X-Followw-Seat-Alert": secrets.token_hex(32)}
    mine = {"X-Followw-Seat-Alert": code}
    assert client.get("/seat-monitor/alerts/me", headers=other).status_code == 404
    seen = client.get("/seat-monitor/alerts/me", headers=mine).json()
    assert [t["code"] for t in seen["targets"]] == ["FGA0001"]
    assert client.delete("/seat-monitor/alerts/me", headers=other).status_code == 204
    assert client.get("/seat-monitor/alerts/me", headers=mine).status_code == 200
    assert client.delete("/seat-monitor/alerts/me", headers=mine).status_code == 204
    assert client.get("/seat-monitor/alerts/me", headers=mine).status_code == 404


def test_botao_parar_da_notificacao_apaga_so_com_token_valido(cenario):
    client, database, *_ = cenario
    _register(client, secrets.token_hex(32))
    with database() as session:
        alert_id = str(session.scalar(select(SeatAlert.id)))
    forged = client.post("/seat-monitor/stop", json={"token": f"{alert_id}.{'0' * 64}"})
    assert forged.status_code == 204
    with database() as session:
        assert session.scalar(select(func.count(SeatAlert.id))) == 1
    client.post("/seat-monitor/stop", json={"token": monitor.stop_token(alert_id)})
    with database() as session:
        assert session.scalar(select(func.count(SeatAlert.id))) == 0


def test_fim_da_matricula_apaga_tudo(cenario):
    client, database, _courier, source, cycle, configure = cenario
    code = secrets.token_hex(32)
    _register(client, code)
    source.seats = {("FGA0001", "01"): Seats(40, 40)}
    cycle()
    ended = datetime.now(UTC) - timedelta(minutes=1)
    configure(ends_at=ended.isoformat())
    assert cycle() == "closed"
    with database() as session:
        for table in ("seat_alerts", "seat_targets", "seat_states", "seat_notices"):
            count = session.scalar(text(f"SELECT count(*) FROM {table}"))
            assert count == 0, table
    state = client.get("/seat-monitor").json()
    assert state["open"] is False and state["period"] is None
    assert _register(client, code).status_code == 409


def test_envelope_morto_apaga_o_cadastro(cenario):
    client, database, courier, source, cycle, _ = cenario
    courier.result = "gone"
    _register(client, secrets.token_hex(32))
    source.seats = {("FGA0001", "01"): Seats(40, 40)}
    cycle()
    source.seats = {("FGA0001", "01"): Seats(40, 39)}
    cycle()
    with database() as session:
        assert session.scalar(select(func.count(SeatAlert.id))) == 0
        assert session.scalar(select(func.count()).select_from(SeatState)) == 1


def test_busca_acha_por_nome_codigo_e_turma(cenario):
    client, *_ = cenario
    for query in ("calculo um", "fga0001", "calculo 1"):
        found = client.get("/seat-monitor/search", params={"q": query}).json()
        assert [s["code"] for s in found] == ["FGA0001"], query
