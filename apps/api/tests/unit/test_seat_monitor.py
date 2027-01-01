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

from api.db.context import apply_context
from api.db.models import (
    Classroom,
    SeatBox,
    SeatState,
    Subject,
    SystemText,
    Unit,
)
from api.modules.seat_monitor import monitor, router
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import get_courier
from api.modules.seat_monitor.monitor import PublicSource, Seats
from api.modules.seat_monitor.notice import describe_schedule, render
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
        self.asked: list[dict[int, set[str]]] = []

    async def observe(self, units, semester):
        self.asked.append(units)
        return dict(self.seats), 0


@pytest.fixture
def cenario(client, database, async_database, monkeypatch):
    from api.main import app

    courier = FakeCourier()
    app.dependency_overrides[get_courier] = lambda: courier
    monkeypatch.setattr(monitor, "async_session", async_database)
    router._offers.clear()
    now = datetime.now(UTC)

    def configure(**changes):
        values = {
            "auto_semester": False,
            "auto_dates": False,
            "semester": "2026.2",
            "starts_at": (now - timedelta(days=1)).isoformat(),
            "ends_at": (now + timedelta(days=4)).isoformat(),
            "silence_minutes": 0,
            "confirm_seconds": 0,
        } | changes
        with database.begin() as session:
            session.merge(SystemText(key="seat_monitor", value=json.dumps(values)))

    with database.begin() as session:
        for code, name in (("FGA0001", "Cálculo Um"), ("FGA0002", "Física")):
            session.add(Subject(code=code, name=name, unit_id=673))
        session.flush()
        for code in ("FGA0001", "FGA0002"):
            session.add(
                Classroom(
                    subject_code=code,
                    number="01",
                    semester="2026.2",
                    schedule="35T23",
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


def _watch(client, key: str, code="FGA0001", number="01", ticket="t" * 200):
    return client.put(
        "/seat-monitor/boxes",
        json={"ticket": ticket, "code": code, "number": number},
        headers={"X-Followw-Seat-Box": key},
    )


def _box(key: str) -> dict:
    return {"X-Followw-Seat-Box": key}


def _count(database, model) -> int:
    with database() as session:
        return session.scalar(select(func.count()).select_from(model))


def test_turma_acima_da_capacidade_so_avisa_quando_sobra_vaga(cenario):
    client, _database, courier, source, cycle, _ = cenario
    assert _watch(client, secrets.token_hex(32)).status_code == 200
    key = ("FGA0001", "01")
    source.seats = {key: Seats(70, 71)}
    assert cycle() == "ran"
    source.seats = {key: Seats(70, 70)}
    cycle()
    assert courier.messages == []
    source.seats = {key: Seats(70, 69)}
    cycle()
    cycle()
    assert len(courier.messages) == 1
    aviso = courier.messages[0]
    assert aviso["title"] == "Abriu vaga: Cálculo Um"
    assert "Turma 01 · 1 vaga" in aviso["body"]
    assert "Ter, Qui 14:00–15:50" in aviso["body"]


def test_consulta_so_o_que_alguem_acompanha_e_avisa_todos_de_uma_vez(cenario):
    client, _database, courier, source, cycle, _ = cenario
    _watch(client, secrets.token_hex(32))
    _watch(client, secrets.token_hex(32))
    key = ("FGA0001", "01")
    source.seats = {key: Seats(40, 40)}
    cycle()
    assert source.asked[-1] == {673: {"FGA0001"}}
    source.seats = {key: Seats(40, 39)}
    cycle()
    assert len(courier.messages) == 2
    with _database() as session:
        state = session.get(SeatState, ("FGA0001", "01", "2026.2"))
        assert state.notified == 2 and state.notified_at is not None


def test_sem_ninguem_acompanhando_nao_ha_consulta(cenario):
    _client, _database, _courier, source, cycle, _ = cenario
    assert cycle() == "idle"
    assert source.asked == []


def test_o_banco_nao_junta_as_turmas_de_uma_pessoa(cenario):
    client, database, _courier, _source, cycle, _ = cenario
    keys = [secrets.token_hex(32) for _ in range(2)]
    ticket = _seal(
        crypto.b64(crypto.public_bytes(ec.generate_private_key(ec.SECP256R1()))),
        _subscription()[1],
    )
    assert _watch(client, keys[0], "FGA0001", ticket=ticket).status_code == 200
    assert _watch(client, keys[1], "FGA0002").status_code == 200
    with database() as session:
        before = set(session.scalars(text("SELECT xmin::text FROM seat_boxes")))
    cycle()
    with database() as session:
        after = list(session.scalars(text("SELECT xmin::text FROM seat_boxes")))
        dump = " ".join(
            str(row)
            for table in ("seat_boxes", "seat_vaults", "seat_status")
            for row in session.execute(text(f"SELECT * FROM {table}"))
        )
        columns = set(
            session.scalars(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'seat_boxes'"
                )
            )
        )
    # criadas em transações diferentes; depois do ciclo, indistinguíveis
    assert len(before) == 2
    assert len(after) == 2 and len(set(after)) == 1
    assert columns == {"id", "verifier", "ticket", "period", "subject_code", "number"}
    assert keys[0] not in dump
    assert "fcm.googleapis.com" not in dump
    assert "testclient" not in dump


def test_so_quem_tem_a_chave_da_caixa_ve_e_apaga(cenario):
    client, database, *_ = cenario
    key = secrets.token_hex(32)
    _watch(client, key)
    other = _box(secrets.token_hex(32))
    assert client.get("/seat-monitor/boxes", headers=other).status_code == 404
    assert client.get("/seat-monitor/boxes", headers=_box(key)).status_code == 200
    client.delete("/seat-monitor/boxes", headers=other)
    assert _count(database, SeatBox) == 1
    client.delete("/seat-monitor/boxes", headers=_box(key))
    assert _count(database, SeatBox) == 0


def test_parar_no_meio_do_embaralhamento_apaga_a_caixa(cenario, async_database):
    client, database, courier, source, _cycle, _ = cenario
    chaves = [letra * 64 for letra in "ab"]
    for chave in chaves:
        assert _watch(client, chave).status_code == 200
    original = monitor.shuffle
    regravou = asyncio.Event()

    async def lento(session):
        await original(session)
        regravou.set()
        await asyncio.sleep(0.4)

    async def corrida():
        async def parar():
            await regravou.wait()
            async with async_database.begin() as session:
                await apply_context(session)
                await monitor.remove_box(session, SeatBox.subject_code == "FGA0001")

        with monitor.use_context(scope=monitor.SCOPE):
            await asyncio.gather(
                monitor.run_cycle(force=True, source=source, courier=courier), parar()
            )

    monitor.shuffle = lento
    try:
        asyncio.run(corrida())
    finally:
        monitor.shuffle = original
    assert _count(database, SeatBox) == 0


def test_cofre_guarda_e_devolve_sem_abrir(cenario):
    client, *_ = cenario
    mine = {"X-Followw-Seat-Vault": secrets.token_hex(32)}
    data = "A" * 200
    assert (
        client.put("/seat-monitor/vault", json={"data": data}, headers=mine).status_code
        == 204
    )
    assert client.get("/seat-monitor/vault", headers=mine).json() == {"data": data}
    client.delete("/seat-monitor/vault", headers=mine)
    assert client.get("/seat-monitor/vault", headers=mine).status_code == 404


def test_botao_parar_da_notificacao_apaga_so_com_token_valido(cenario):
    client, database, *_ = cenario
    _watch(client, secrets.token_hex(32))
    with database() as session:
        box_id = str(session.scalar(select(SeatBox.id)))
    forged = client.post("/seat-monitor/stop", json={"token": f"{box_id}.{'0' * 64}"})
    assert forged.status_code == 204
    assert _count(database, SeatBox) == 1
    client.post("/seat-monitor/stop", json={"token": monitor.stop_token(box_id)})
    assert _count(database, SeatBox) == 0


def test_fim_da_matricula_apaga_tudo(cenario):
    client, database, _courier, source, cycle, configure = cenario
    key = secrets.token_hex(32)
    _watch(client, key)
    client.put(
        "/seat-monitor/vault",
        json={"data": "A" * 200},
        headers={"X-Followw-Seat-Vault": key},
    )
    source.seats = {("FGA0001", "01"): Seats(40, 40)}
    cycle()
    ended = datetime.now(UTC) - timedelta(minutes=1)
    configure(ends_at=ended.isoformat())
    assert cycle() == "closed"
    with database() as session:
        for table in ("seat_boxes", "seat_vaults", "seat_states", "seat_notices"):
            count = session.scalar(text(f"SELECT count(*) FROM {table}"))
            assert count == 0, table
    state = client.get("/seat-monitor").json()
    assert state["open"] is False and state["period"] is None
    assert _watch(client, key).status_code == 409


def test_envelope_morto_apaga_a_caixa(cenario):
    client, database, courier, source, cycle, _ = cenario
    courier.result = "gone"
    _watch(client, secrets.token_hex(32))
    source.seats = {("FGA0001", "01"): Seats(40, 40)}
    cycle()
    source.seats = {("FGA0001", "01"): Seats(40, 39)}
    cycle()
    assert _count(database, SeatBox) == 0
    assert _count(database, SeatState) == 1


def test_oferta_traz_o_semestre_monitorado_com_horario_e_unidade(cenario):
    client, database, *_ = cenario
    with database() as session:
        unit = session.scalar(select(Unit.code).where(Unit.id == 673))
    offer = client.get("/seat-monitor/offer").json()
    assert offer["semester"] == "2026.2"
    first = offer["subjects"][0]
    assert (first["code"], first["unit"]) == ("FGA0001", unit)
    assert first["classes"][0]["schedule"] == "35T23"


def test_varios_trabalhadores_consultam_cada_departamento_uma_vez():
    abertos, pico, consultados = 0, 0, []

    class Classrooms:
        async def search(self, unit, **_):
            nonlocal abertos, pico
            abertos += 1
            pico = max(pico, abertos)
            await asyncio.sleep(0.02)
            abertos -= 1
            consultados.append(unit)
            return []

    class Client:
        def __init__(self, **_):
            self.classrooms = Classrooms()

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            return None

    units = {unit: {"X"} for unit in range(7)}
    source = PublicSource(workers=3, gap=0, client=Client)
    assert asyncio.run(source.observe(units, "2027.1")) == ({}, 0)
    assert sorted(consultados) == list(range(7))
    assert pico == 3


def test_semestre_segue_para_a_proxima_matricula_do_calendario():
    from api.academic_calendar import load_academic_calendar

    calendar = load_academic_calendar()
    settings = config.MonitorSettings()
    depois = datetime(2026, 12, 16, tzinfo=config.BRASILIA)
    window = config.resolve(settings, calendar, depois)
    assert window.semester == "2027.1"
    assert window.starts_at.date().isoformat() == "2027-03-10"
    assert window.ends_at.date().isoformat() == "2027-03-15"
    com_verao = settings.model_copy(update={"include_summer": True})
    assert config.resolve(com_verao, calendar, depois).semester == "2026.4"


def test_texto_do_aviso_traduz_horario_e_descarta_linha_vazia():
    assert describe_schedule("246M34") == "Seg, Qua, Sex 10:00–11:50"
    # blocos separados não viram um só; os seguidos, sim
    assert describe_schedule("5T14") == "Qui 12:55–13:50 | Qui 16:00–16:55"
    assert describe_schedule("35M5 35T1") == "Ter, Qui 12:00–13:50"
    assert describe_schedule(None) == ""
    assert render("{materia}\n{professor}", {"materia": "A", "professor": ""}) == "A"
    with pytest.raises(ValueError):
        config.MonitorSettings(notice_title="Vaga em {sala}")


def test_desligado_nao_le_nao_aceita_e_guarda_os_cadastros(cenario):
    client, database, courier, source, cycle, configure = cenario
    key = secrets.token_hex(32)
    _watch(client, key)
    period = client.get("/seat-monitor").json()["period"]
    configure(enabled=False)
    state = client.get("/seat-monitor").json()
    assert (state["open"], state["disabled"]) == (False, True)
    assert state["period"] == period
    assert state["popup_title"].startswith("Você está fora do período")
    assert _watch(client, secrets.token_hex(32)).status_code == 409
    assert client.get("/seat-monitor/offer").status_code == 409
    body = {"ticket": "t" * 200}
    assert client.post("/seat-monitor/test", json=body).status_code == 409
    assert cycle() == "disabled"
    assert source.asked == [] and courier.messages == []
    assert _count(database, SeatBox) == 1
    configure()
    assert client.get("/seat-monitor", headers={}).json()["open"] is True
    assert client.get("/seat-monitor/boxes", headers=_box(key)).status_code == 200


def test_aviso_de_fechado_mostra_a_proxima_data_automatica_ou_digitada(cenario):
    client, *_, configure = cenario
    configure(enabled=False, auto_dates=True, auto_semester=True, semester="")
    assert client.get("/seat-monitor").json()["next"]["starts_at"] is not None
    configure(
        enabled=False,
        announce_auto=False,
        announce_starts_at="2030-03-10T14:00:00-03:00",
        announce_ends_at="2030-03-15T23:59:00-03:00",
    )
    assert client.get("/seat-monitor").json()["next"]["starts_at"].startswith("2030-03")


def test_cadastros_e_cofres_ficam_fora_do_diario_do_banco(cenario):
    _client, database, *_ = cenario
    with database() as session:
        kinds = dict(
            session.execute(
                text(
                    "SELECT relname, relpersistence::text FROM pg_class "
                    "WHERE relname IN ('seat_boxes', 'seat_vaults') AND relkind = 'r'"
                )
            ).all()
        )
    assert kinds == {"seat_boxes": "u", "seat_vaults": "u"}


def test_oferta_segue_o_catalogo_assim_que_ele_muda(cenario):
    client, database, *_ = cenario
    first = client.get("/seat-monitor/offer").json()["subjects"][0]["classes"][0]
    assert first["occupied"] == 40
    with database.begin() as session:
        turma = session.scalar(
            select(Classroom).where(Classroom.subject_code == "FGA0001")
        )
        turma.occupied = 12
        turma.updated_at = datetime.now(UTC) + timedelta(seconds=1)
    again = client.get("/seat-monitor/offer").json()["subjects"][0]["classes"][0]
    assert again["occupied"] == 12


def test_fora_do_horario_de_leitura_nao_consulta(cenario):
    client, _database, _courier, source, cycle, configure = cenario
    _watch(client, secrets.token_hex(32))
    hour = datetime.now(config.BRASILIA).hour
    fora = (0, 1) if hour >= 1 else (1, 2)
    configure(read_from_hour=fora[0], read_until_hour=fora[1])
    assert cycle() == "paused"
    assert source.asked == []


def test_aviso_que_ficou_para_depois_nao_sai_se_a_turma_lotou_de_novo(cenario):
    client, database, courier, source, cycle, _ = cenario
    _watch(client, secrets.token_hex(32))
    key = ("FGA0001", "01")
    source.seats = {key: Seats(40, 40)}
    cycle()
    courier.result = "retry"
    source.seats = {key: Seats(40, 39)}
    cycle()
    tentativas = len(courier.messages)
    courier.result = "sent"
    source.seats = {key: Seats(40, 40)}
    cycle()
    assert len(courier.messages) == tentativas
    with database() as session:
        assert session.scalar(text("SELECT status FROM seat_notices")) == "expired"


def test_login_exigido_e_so_um_aviso_para_a_tela(cenario):
    client, *_, configure = cenario
    assert client.get("/seat-monitor").json()["require_login"] is False
    configure(require_login=True)
    assert client.get("/seat-monitor").json()["require_login"] is True
    # o monitor continua sem sessão: o cadastro não pede conta nem guarda quem é
    assert _watch(client, secrets.token_hex(32)).status_code == 200


def test_teste_com_atraso_e_agendado_para_depois(cenario, monkeypatch):
    client, _database, courier, *_ = cenario
    agendados = []
    monkeypatch.setattr(
        router.trial_devices, "later", lambda delay, send: agendados.append(delay)
    )
    body = {"ticket": "t" * 200, "delay": 30}
    assert client.post("/seat-monitor/test", json=body).json() == {
        "status": "scheduled"
    }
    assert agendados == [30] and courier.messages == []


def test_ciclo_libera_trava_se_entrega_falhar(cenario):
    from api.modules.seat_monitor.models import SeatStatus

    client, database, _courier, source, _cycle, _ = cenario
    _watch(client, secrets.token_hex(32))
    source.seats = {("FGA0001", "01"): Seats(40, 40)}
    asyncio.run(monitor.run_cycle(force=True, source=source, courier=FakeCourier()))
    source.seats = {("FGA0001", "01"): Seats(40, 39)}

    class Quebrado:
        async def keys(self):
            return {"sealing": "s", "vapid": "v"}

        async def deliver(self, ticket, message, ttl=900):
            raise RuntimeError("falha simulada no carteiro")

    asyncio.run(monitor.run_cycle(force=True, source=source, courier=Quebrado()))
    with database() as session:
        status = session.get(SeatStatus, 1)
        assert status is not None
        assert status.lease_until is None
        assert status.error == "RuntimeError"
