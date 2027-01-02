"""Rotas do monitor. Sem login e sem cookies.

Cada turma é uma caixa com chave própria, derivada no navegador a partir do código. O servidor não
recebe o código nem consegue saber quais caixas são da mesma pessoa. A busca e os filtros rodam no
aparelho, sobre o catálogo público inteiro: o servidor não vê o que a pessoa procura.
"""

import hmac
import re
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, text

from api import trial_devices
from api.anonymous import anonymous_key
from api.cache import NoStore
from api.core.config import settings as runtime
from api.db.context import set_context
from api.db.main import DatabaseDep
from api.db.models import Classroom, Subject, Unit
from api.flags import menu
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import Courier, get_courier
from api.modules.seat_monitor.models import SeatBox, SeatState, SeatStatus, SeatVault
from api.modules.seat_monitor.monitor import (
    PAGE,
    SCOPE,
    remove_box,
    stop_token,
)
from api.modules.seat_monitor.notice import SAMPLE, render
from api.rate_limit import memory_quota

_KEY = re.compile(r"^[0-9a-f]{64}$")
_offers: dict[str, tuple[tuple, list]] = {}


async def _scope() -> None:
    set_context(scope=SCOPE)


router = APIRouter(dependencies=[Depends(_scope), NoStore], include_in_schema=False)
CourierDep = Annotated[Courier, Depends(get_courier)]


def _derived(value: str | None, scope: str) -> str:
    if not value or not _KEY.fullmatch(value):
        raise HTTPException(400, "Chave do aviso inválida.")
    return anonymous_key(value, scope)


async def _box_key(
    key: Annotated[str | None, Header(alias="X-Followw-Seat-Box")] = None,
) -> str:
    return _derived(key, "seat-box")


async def _vault_key(
    key: Annotated[str | None, Header(alias="X-Followw-Seat-Vault")] = None,
) -> str:
    return _derived(key, "seat-vault")


BoxKey = Annotated[str, Depends(_box_key)]
VaultKey = Annotated[str, Depends(_vault_key)]


class BoxInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str = Field(pattern=r"^[A-Za-z0-9_-]{100,4096}$")
    code: str = Field(pattern=r"^[A-Z]{2,6}[0-9]{3,5}$")
    number: str = Field(default="", pattern=r"^[0-9A-Z]{0,4}$")


class VaultInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    data: str = Field(pattern=r"^[A-Za-z0-9_-]{20,12000}$")


class Ticket(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str = Field(min_length=100, max_length=4096)


class TestTicket(Ticket):
    delay: int = Field(default=0, ge=0, le=60)


class Stop(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(max_length=120)


async def _visible(session) -> bool:
    return (await menu(session)).get("monitor", True)


async def _open(session) -> config.Monitor:
    current = await config.current(session, datetime.now(UTC))
    if not current.open or not await _visible(session):
        raise HTTPException(409, "O monitor está fechado agora.")
    return current


@router.get("")
async def state(db: DatabaseDep, courier: CourierDep) -> dict:
    keys = await courier.keys()

    async def read(session):
        current = await config.current(session, datetime.now(UTC))
        settings, window = current.settings, current.window
        status = await session.get(SeatStatus, 1)
        calendar = await config.read_calendar(session)
        announced = config.announced(settings, calendar, current.now)
        return {
            "visible": await _visible(session),
            "open": current.open,
            "disabled": not settings.enabled,
            "require_login": settings.require_login,
            "popup_title": settings.popup_title,
            "popup_text": settings.popup_text,
            "next": announced._asdict(),
            "registrations": settings.registrations_open,
            "closed_message": settings.closed_message,
            "testing": settings.testing(),
            "semester": window.semester,
            "period": current.period,
            "starts_at": window.starts_at,
            "ends_at": window.ends_at,
            "interval_minutes": settings.interval_minutes,
            "max_targets": settings.max_targets,
            "last_check": status.last_finished if status else None,
            "keys": keys,
        }

    return await db.read(read)


async def offer_version(session, semester: str) -> tuple:
    """Muda assim que a sincronização toca numa turma do semestre."""
    row = await session.execute(
        select(func.count(Classroom.id), func.max(Classroom.updated_at)).where(
            Classroom.semester == semester, Classroom.offer_active
        )
    )
    return tuple(row.one())


async def offered(session, semester: str) -> list:
    """Catálogo público do semestre, sempre na versão mais recente."""
    version = await offer_version(session, semester)
    cached = _offers.get(semester)
    if cached and cached[0] == version:
        return cached[1]
    rows = await session.execute(
        select(Classroom, Subject.name, Unit.code)
        .join(Subject, Subject.code == Classroom.subject_code)
        .outerjoin(Unit, Unit.id == Subject.unit_id)
        .where(Classroom.semester == semester, Classroom.offer_active)
        .order_by(Classroom.subject_code, Classroom.number)
    )
    subjects: dict[str, dict] = {}
    for row, name, unit in rows:
        entry = subjects.setdefault(
            row.subject_code,
            {"code": row.subject_code, "name": name, "unit": unit, "classes": []},
        )
        entry["classes"].append(
            {
                "number": row.number,
                "schedule": row.schedule,
                "room": row.room,
                "professors": [p.name for p in row.professors],
                "vacancies": row.vacancies,
                "occupied": row.occupied,
            }
        )
    result = list(subjects.values())
    _offers[semester] = (version, result)
    return result


@router.get("/offer")
async def offer(db: DatabaseDep) -> dict:
    """Toda a oferta do semestre monitorado: a busca roda no aparelho."""

    async def read(session):
        semester = (await _open(session)).window.semester
        return {"semester": semester, "subjects": await offered(session, semester)}

    return await db.read(read)


@router.put("/boxes", dependencies=[memory_quota("seat_box", 300)])
async def put_box(body: BoxInput, verifier: BoxKey, db: DatabaseDep) -> dict:
    async def write(session):
        current = await _open(session)
        if await session.get(Subject, body.code) is None:
            raise HTTPException(422, "Disciplina desconhecida.")
        await session.execute(text("SELECT pg_advisory_xact_lock(865942131)"))
        box = await session.scalar(select(SeatBox).where(SeatBox.verifier == verifier))
        if box is None:
            if not current.settings.registrations_open:
                raise HTTPException(409, current.settings.closed_message)
            total = await session.scalar(select(func.count(SeatBox.id))) or 0
            if total >= current.settings.max_boxes:
                raise HTTPException(409, "O monitor está lotado. Tente mais tarde.")
            box = SeatBox(verifier=verifier)
            session.add(box)
        box.ticket, box.period = body.ticket, current.period
        box.subject_code, box.number = body.code, body.number
        return {"saved": True}

    return await db.write(write)


@router.get("/boxes")
async def get_box(verifier: BoxKey, db: DatabaseDep) -> dict:
    async def read(session):
        current = await _open(session)
        box = await session.scalar(select(SeatBox).where(SeatBox.verifier == verifier))
        if box is None:
            raise HTTPException(404, "Esta turma não está mais acompanhada.")
        query = select(SeatState).where(
            SeatState.subject_code == box.subject_code,
            SeatState.semester == current.window.semester,
        )
        if box.number:
            query = query.where(SeatState.number == box.number)
        return {
            "seats": [
                {
                    "number": s.number,
                    "vacancies": s.vacancies,
                    "occupied": s.occupied,
                    "seen_at": s.seen_at,
                }
                for s in await session.scalars(query.order_by(SeatState.number))
            ]
        }

    return await db.read(read)


@router.delete("/boxes", status_code=204)
async def delete_box(verifier: BoxKey, db: DatabaseDep) -> None:
    await db.write(lambda session: remove_box(session, SeatBox.verifier == verifier))


@router.put("/vault", status_code=204, dependencies=[memory_quota("seat_vault", 300)])
async def put_vault(body: VaultInput, verifier: VaultKey, db: DatabaseDep) -> None:
    async def write(session):
        current = await _open(session)
        await session.execute(text("SELECT pg_advisory_xact_lock(865942132)"))
        vault = await session.get(SeatVault, verifier)
        if vault is None:
            if not current.settings.registrations_open:
                raise HTTPException(409, current.settings.closed_message)
            total = await session.scalar(select(func.count(SeatVault.verifier))) or 0
            if total >= current.settings.max_boxes:
                raise HTTPException(409, "O monitor está lotado. Tente mais tarde.")
            vault = SeatVault(verifier=verifier)
            session.add(vault)
        vault.period, vault.data = current.period, body.data

    await db.write(write)


@router.get("/vault", dependencies=[memory_quota("seat_restore", 60)])
async def get_vault(verifier: VaultKey, db: DatabaseDep) -> dict:
    async def read(session):
        await _open(session)
        vault = await session.get(SeatVault, verifier)
        if vault is None:
            raise HTTPException(404, "Nenhum aviso com este código.")
        return {"data": vault.data}

    return await db.read(read)


@router.delete("/vault", status_code=204)
async def delete_vault(verifier: VaultKey, db: DatabaseDep) -> None:
    async def write(session):
        await session.execute(delete(SeatVault).where(SeatVault.verifier == verifier))

    await db.write(write)


@router.post("/test", dependencies=[memory_quota("seat_test", 30)])
async def test(body: TestTicket, courier: CourierDep, db: DatabaseDep) -> dict:
    """Teste sem cadastro: o envelope é entregue e esquecido. Usa o texto do painel."""
    settings = (await db.read(_open)).settings
    message = {
        "title": f"[Teste] {render(settings.notice_title, SAMPLE)}"[:80],
        "body": render(settings.notice_body, SAMPLE)[:240],
        "url": PAGE,
        "tag": "teste-monitor",
    }

    async def send() -> str:
        return await courier.deliver(body.ticket, message, ttl=300)

    if body.delay:
        # o envelope fica só na memória até sair; dá tempo de fechar o navegador
        trial_devices.later(body.delay, send)
        return {"status": "scheduled"}
    return {"status": await send()}


class DeviceTicket(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ticket: str = Field(pattern=r"^[A-Za-z0-9_-]{100,4096}$")


def _development() -> None:
    if runtime.environment == "production":
        raise HTTPException(404, "Só existe no ambiente local.")


@router.post("/devices", dependencies=[memory_quota("seat_devices", 30)])
async def add_device(body: DeviceTicket) -> dict:
    """Este aparelho aceita os testes disparados pelo painel. Só na memória."""
    _development()
    return {"devices": trial_devices.add(body.ticket)}


@router.delete(
    "/devices", status_code=204, dependencies=[memory_quota("seat_devices", 30)]
)
async def remove_device(body: DeviceTicket) -> None:
    _development()
    trial_devices.remove(body.ticket)


@router.post("/stop", status_code=204, dependencies=[memory_quota("seat_stop", 60)])
async def stop(body: Stop, db: DatabaseDep) -> None:
    """Botão "parar esta turma" da própria notificação."""
    box_id = body.token.partition(".")[0]
    try:
        parsed = uuid.UUID(box_id)
    except ValueError:
        return
    if not hmac.compare_digest(body.token.encode(), stop_token(box_id).encode()):
        return
    await db.write(lambda session: remove_box(session, SeatBox.id == parsed))
