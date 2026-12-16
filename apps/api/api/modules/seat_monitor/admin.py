"""Seção "Monitor de vagas" do painel. Só números somados: não há como listar pessoas."""

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select

from api.core.config import settings as runtime
from api.db.main import DatabaseDep
from api.db.models import Classroom, Subject, Unit
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import get_courier
from api.modules.seat_monitor.models import SeatBox, SeatNotice, SeatState, SeatStatus
from api.modules.seat_monitor.monitor import (
    counts,
    ensure_status,
    purge,
    run_cycle,
)
from api.modules.seat_monitor.notice import SAMPLE, render

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> dict:
    keys = await get_courier().keys()

    async def read(session):
        now = datetime.now(UTC)
        current = await config.current(session, now)
        status = await session.get(SeatStatus, 1)
        semester = current.window.semester
        watched = await session.execute(
            select(
                SeatBox.subject_code,
                SeatBox.number,
                Subject.name,
                Unit.code,
                func.count(SeatBox.id),
            )
            .join(Subject, Subject.code == SeatBox.subject_code)
            .outerjoin(Unit, Unit.id == Subject.unit_id)
            .group_by(SeatBox.subject_code, SeatBox.number, Subject.name, Unit.code)
            .order_by(func.count(SeatBox.id).desc(), SeatBox.subject_code)
            .limit(100)
        )
        states = {
            (s.subject_code, s.number): s
            for s in await session.scalars(
                select(SeatState).where(SeatState.semester == semester)
            )
        }
        classes = []
        for code, number, name, unit, people in watched:
            state = states.get((code, number))
            classes.append(
                {
                    "code": code,
                    "number": number,
                    "name": name,
                    "unit": unit,
                    "people": people,
                    "vacancies": state.vacancies if state else None,
                    "occupied": state.occupied if state else None,
                }
            )
        calendar = await config.read_calendar(session)
        return {
            "settings": current.settings.model_dump(mode="json"),
            "defaults": config.MonitorSettings().model_dump(mode="json"),
            "open": current.open,
            "semester": semester,
            "starts_at": current.window.starts_at,
            "ends_at": current.window.ends_at,
            "windows": [
                w._asdict()
                for w in config.calendar_windows(calendar, True)
                if w.ends_at > now
            ][:6],
            "test_allowed": runtime.environment != "production",
            "courier": bool(keys),
            "semesters": list(
                await session.scalars(
                    select(Classroom.semester)
                    .distinct()
                    .order_by(Classroom.semester.desc())
                    .limit(6)
                )
            ),
            **await counts(session),
            "watched": classes,
            "status": None
            if status is None
            else {
                name: getattr(status, name)
                for name in (
                    "last_started",
                    "last_finished",
                    "units",
                    "workers",
                    "duration_ms",
                    "classes",
                    "failures",
                    "opened",
                    "sent",
                    "error",
                )
            },
        }

    return await db.read(read)


@router.put("/settings", dependencies=[auth.require_permission("configure")])
async def update_settings(
    body: config.MonitorSettings, request: Request, db: DatabaseDep
) -> config.MonitorSettings:
    if not body.auto_dates and (
        body.starts_at and body.ends_at and body.ends_at <= body.starts_at
    ):
        raise HTTPException(422, "O fim precisa ser depois do início.")
    if body.test_mode and runtime.environment == "production":
        raise HTTPException(422, "O modo de teste não existe em produção.")

    async def write(session):
        await config.save(session, body)
        await session.flush()
        current = await config.current(session, datetime.now(UTC))
        await purge(session, current.period)
        await log(
            session,
            "seat_monitor.settings",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )
        return body

    return await db.write(write)


@router.post("/run", dependencies=[auth.require_permission("operations")])
async def run_now() -> dict:
    return {"result": await run_cycle(force=True)}


class Simulation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(pattern=r"^[A-Z]{2,6}[0-9]{3,5}$")
    number: str = Field(pattern=r"^[0-9A-Z]{1,4}$")


@router.post("/simulate", dependencies=[auth.require_permission("configure")])
async def simulate(body: Simulation, request: Request, db: DatabaseDep) -> dict:
    """Lota a turma, lê, abre uma vaga e lê de novo: o aviso sai como sairia de verdade."""
    key = f"{body.code}|{body.number}"

    async def forge(vacancies: int, occupied: int) -> None:
        async def write(session):
            current = await config.current(session, datetime.now(UTC))
            if not current.settings.testing():
                raise HTTPException(409, "Ligue o modo de teste para simular.")
            await ensure_status(session)
            status = await session.get(SeatStatus, 1)
            status.simulated = {**status.simulated, key: [vacancies, occupied]}
            # Uma simulação repetida não pode ficar presa no silêncio da anterior.
            await session.execute(
                delete(SeatNotice).where(
                    SeatNotice.subject_code == body.code,
                    SeatNotice.number == body.number,
                )
            )
            await log(
                session,
                "seat_monitor.simulate",
                detail=f"{key} {occupied}/{vacancies}",
                actor=request.state.admin,
            )

        await db.write(write)

    await forge(30, 30)
    await run_cycle(force=True)
    await forge(30, 29)
    result = await run_cycle(force=True)

    async def read(session):
        status = await session.get(SeatStatus, 1)
        return {"result": result, "opened": status.opened, "sent": status.sent}

    return await db.read(read)


class Preview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notice_title: str = Field(max_length=80)
    notice_body: str = Field(max_length=240)


@router.post("/preview", dependencies=[auth.require_permission("operations")])
async def preview(body: Preview) -> dict:
    return {
        "title": render(body.notice_title, SAMPLE),
        "body": render(body.notice_body, SAMPLE),
    }


@router.post("/purge", dependencies=[auth.require_permission("configure")])
async def purge_all(request: Request, db: DatabaseDep) -> dict:
    async def write(session):
        removed = await purge(session, None)
        await log(session, "seat_monitor.purge", actor=request.state.admin)
        return {"removed": removed}

    return await db.write(write)
