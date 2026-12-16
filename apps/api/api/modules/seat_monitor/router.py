"""Rotas do monitor. Sem login e sem cookies: a posse é o código de 256 bits do navegador."""

import hmac
import re
import time
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sigaa_client import lookup_key
from sqlalchemy import delete, select

from api.anonymous import anonymous_key
from api.cache import NoStore
from api.db.context import set_context
from api.db.main import DatabaseDep
from api.db.models import Classroom, Curriculum, CurriculumComponent, Subject
from api.flags import menu
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import Courier, get_courier
from api.modules.seat_monitor.models import SeatAlert, SeatState, SeatStatus, SeatTarget
from api.modules.seat_monitor.monitor import PAGE, SCOPE, semester_of, stop_token
from api.rate_limit import publish_quota

_CODE = re.compile(r"^[0-9a-f]{64}$")
_SEARCH_TTL = 300
_offer: dict[str, tuple[float, list]] = {}
MAX_TESTS = 20


async def _scope() -> None:
    set_context(scope=SCOPE)


router = APIRouter(dependencies=[Depends(_scope), NoStore], include_in_schema=False)
CourierDep = Annotated[Courier, Depends(get_courier)]


def _verifier(
    code: Annotated[str | None, Header(alias="X-Followw-Seat-Alert")] = None,
) -> str:
    if not code or not _CODE.fullmatch(code):
        raise HTTPException(400, "Código do aviso inválido.")
    return anonymous_key(code, "seat-alert")


Verifier = Annotated[str, Depends(_verifier)]


class Target(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(pattern=r"^[A-Z]{2,6}[0-9]{3,5}$")
    number: str = Field(default="", pattern=r"^[0-9A-Z]{0,4}$")
    enabled: bool = True


class AlertInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str | None = Field(default=None, min_length=100, max_length=4096)
    targets: list[Target] | None = Field(default=None, max_length=60)
    paused: bool | None = None


async def _visible(session) -> bool:
    return (await menu(session)).get("monitor", True)


async def _open(session) -> tuple[config.MonitorSettings, str]:
    settings = await config.load(session)
    period = settings.period(datetime.now(UTC))
    if period is None or not await _visible(session):
        raise HTTPException(409, "O monitor está fechado agora.")
    return settings, period


@router.get("")
async def state(db: DatabaseDep, courier: CourierDep) -> dict:
    keys = await courier.keys()

    async def read(session):
        settings = await config.load(session)
        now = datetime.now(UTC)
        status = await session.get(SeatStatus, 1)
        return {
            "visible": await _visible(session),
            "open": settings.is_open(now),
            "registrations": settings.registrations_open,
            "closed_message": settings.closed_message,
            "testing": settings.testing(),
            "semester": await semester_of(session, settings),
            "period": settings.period(now),
            "starts_at": settings.starts_at,
            "ends_at": settings.ends_at,
            "interval_minutes": settings.interval_minutes,
            "max_targets": settings.max_targets,
            "last_check": status.last_finished if status else None,
            "keys": keys,
        }

    return await db.read(read)


async def _offered(session, semester: str) -> list:
    """Oferta do semestre em memória por alguns minutos: é catálogo público."""
    cached = _offer.get(semester)
    if cached and time.monotonic() - cached[0] < _SEARCH_TTL:
        return cached[1]
    rows = await session.execute(
        select(
            Classroom.subject_code,
            Subject.name,
            Classroom.number,
            Classroom.schedule,
            Classroom.vacancies,
            Classroom.occupied,
        )
        .join(Subject, Subject.code == Classroom.subject_code)
        .where(Classroom.semester == semester, Classroom.offer_active)
        .order_by(Classroom.subject_code, Classroom.number)
    )
    subjects: dict[str, dict] = {}
    for code, name, number, schedule, vacancies, occupied in rows:
        entry = subjects.setdefault(
            code,
            {"code": code, "name": name, "key": lookup_key(name), "classes": []},
        )
        entry["classes"].append(
            {
                "number": number,
                "schedule": schedule,
                "vacancies": vacancies,
                "occupied": occupied,
            }
        )
    result = list(subjects.values())
    if result:
        _offer[semester] = (time.monotonic(), result)
    return result


def rank(subject: dict, terms: list[str], course: set[str]) -> tuple | None:
    """Matérias do curso da pessoa primeiro; depois código exato, começo do código e nome.

    Um termo só de números também casa com o número da turma ("calculo 3").
    """
    code = subject["code"].lower()
    name = subject["key"]
    numbers = {c["number"].lstrip("0") for c in subject["classes"]}
    if not all(
        t in code or t in name or (t.isdigit() and t.lstrip("0") in numbers)
        for t in terms
    ):
        return None
    first = terms[0] if terms else ""
    if code in ("".join(terms), first):
        match = 0
    elif first and code.startswith(first):
        match = 1
    elif name.startswith(" ".join(terms)):
        match = 2
    else:
        match = 3
    return (subject["code"] not in course, match, name, subject["code"])


async def _course_codes(session, course_id: int | None) -> set[str]:
    if course_id is None:
        return set()
    rows = await session.scalars(
        select(CurriculumComponent.subject_code)
        .join(Curriculum, Curriculum.id == CurriculumComponent.curriculum_id)
        .where(Curriculum.course_id == course_id, Curriculum.active)
        .distinct()
    )
    return set(rows)


@router.get("/search")
async def search(
    db: DatabaseDep,
    q: Annotated[str, Query(max_length=60)] = "",
    course: Annotated[int | None, Query(ge=1)] = None,
    codes: Annotated[str, Query(max_length=600)] = "",
) -> list[dict]:
    """Busca na oferta guardada; não vai ao SIGAA e não registra o texto."""

    async def read(session):
        settings = await config.load(session)
        offered = await _offered(session, await semester_of(session, settings))
        mine = await _course_codes(session, course)
        wanted = {c for c in codes.split(",") if c}
        if wanted:
            found = [s for s in offered if s["code"] in wanted]
        else:
            terms = lookup_key(q).split()
            ranked = sorted(
                (key, s)
                for s in offered
                if (terms or s["code"] in mine) and (key := rank(s, terms, mine))
            )
            found = [s for _, s in ranked[:25]]
        return [
            {
                "code": s["code"],
                "name": s["name"],
                "in_course": s["code"] in mine,
                "classes": s["classes"],
            }
            for s in found
        ]

    return await db.read(read)


async def _view(session, alert: SeatAlert) -> dict:
    rows = (
        await session.execute(
            select(SeatTarget, Subject.name)
            .join(Subject, Subject.code == SeatTarget.subject_code)
            .where(SeatTarget.alert_id == alert.id)
            .order_by(SeatTarget.subject_code, SeatTarget.number)
        )
    ).all()
    codes = {t.subject_code for t, _ in rows}
    states = await session.scalars(
        select(SeatState).where(SeatState.subject_code.in_(codes))
    )
    seats: dict[str, list] = {}
    for s in states:
        seats.setdefault(s.subject_code, []).append(
            {"number": s.number, "open": s.open, "seen_at": s.seen_at}
        )
    return {
        "paused": alert.paused,
        "targets": [
            {
                "code": t.subject_code,
                "name": name,
                "number": t.number,
                "enabled": t.enabled,
                "seats": [
                    s
                    for s in seats.get(t.subject_code, [])
                    if t.number in ("", s["number"])
                ],
            }
            for t, name in rows
        ],
    }


async def _find(session, verifier: str) -> SeatAlert:
    alert = await session.scalar(
        select(SeatAlert).where(SeatAlert.verifier == verifier)
    )
    if alert is None:
        raise HTTPException(404, "Nenhum aviso com este código.")
    return alert


async def _set_targets(
    session, alert: SeatAlert, targets: list[Target], limit: int
) -> None:
    if len({(t.code, t.number) for t in targets}) > limit:
        raise HTTPException(422, f"Acompanhe no máximo {limit} turmas.")
    codes = {t.code for t in targets}
    known = set(
        await session.scalars(select(Subject.code).where(Subject.code.in_(codes)))
    )
    if codes - known:
        raise HTTPException(422, "Disciplina desconhecida.")
    await session.execute(delete(SeatTarget).where(SeatTarget.alert_id == alert.id))
    for target in {(t.code, t.number): t for t in targets}.values():
        session.add(
            SeatTarget(
                alert_id=alert.id,
                subject_code=target.code,
                number=target.number,
                enabled=target.enabled,
            )
        )
    await session.flush()


@router.post("/alerts", status_code=201, dependencies=[publish_quota("seat_alert", 20)])
async def create(body: AlertInput, verifier: Verifier, db: DatabaseDep) -> dict:
    if not body.ticket or not body.targets:
        raise HTTPException(422, "Escolha ao menos uma turma e ative as notificações.")

    async def write(session):
        settings, period = await _open(session)
        if not settings.registrations_open:
            raise HTTPException(409, settings.closed_message)
        alert = await session.scalar(
            select(SeatAlert).where(SeatAlert.verifier == verifier)
        )
        if alert is None:
            alert = SeatAlert(
                verifier=verifier,
                ticket=body.ticket,
                period=period,
                paused=False,
                tests=0,
            )
            session.add(alert)
            await session.flush()
        alert.ticket = body.ticket
        await _set_targets(session, alert, body.targets, settings.max_targets)
        return await _view(session, alert)

    return await db.write(write)


@router.get("/alerts/me")
async def read_alert(verifier: Verifier, db: DatabaseDep) -> dict:
    async def read(session):
        await _open(session)
        return await _view(session, await _find(session, verifier))

    return await db.read(read)


@router.patch("/alerts/me", dependencies=[publish_quota("seat_edit", 120)])
async def update_alert(body: AlertInput, verifier: Verifier, db: DatabaseDep) -> dict:
    async def write(session):
        settings, _ = await _open(session)
        alert = await _find(session, verifier)
        if body.ticket is not None:
            alert.ticket = body.ticket
        if body.paused is not None:
            alert.paused = body.paused
        if body.targets is not None:
            await _set_targets(session, alert, body.targets, settings.max_targets)
        return await _view(session, alert)

    return await db.write(write)


@router.delete("/alerts/me", status_code=204)
async def remove(verifier: Verifier, db: DatabaseDep) -> None:
    async def write(session):
        await session.execute(delete(SeatAlert).where(SeatAlert.verifier == verifier))

    await db.write(write)


@router.post("/alerts/me/test", dependencies=[publish_quota("seat_test", 30)])
async def test(verifier: Verifier, db: DatabaseDep, courier: CourierDep) -> dict:
    async def write(session):
        await _open(session)
        alert = await _find(session, verifier)
        if alert.tests >= MAX_TESTS:
            raise HTTPException(429, "Limite de testes deste aviso atingido.")
        alert.tests += 1
        return alert.ticket, str(alert.id)

    ticket, alert_id = await db.write(write)
    status = await courier.deliver(
        ticket,
        {
            "title": "Followw: teste do monitor de vagas",
            "body": "As notificações estão funcionando. É assim que o aviso de vaga chega.",
            "url": PAGE,
            "tag": "teste-monitor",
            "stop": stop_token(alert_id),
        },
        ttl=300,
    )
    return {"status": status}


class Stop(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(max_length=120)


@router.post("/stop", status_code=204, dependencies=[publish_quota("seat_stop", 30)])
async def stop(body: Stop, db: DatabaseDep) -> None:
    """Botão "parar avisos" da própria notificação."""
    alert_id = body.token.partition(".")[0]
    try:
        parsed = uuid.UUID(alert_id)
    except ValueError:
        return
    if not hmac.compare_digest(body.token.encode(), stop_token(alert_id).encode()):
        return

    async def write(session):
        await session.execute(delete(SeatAlert).where(SeatAlert.id == parsed))

    await db.write(write)
