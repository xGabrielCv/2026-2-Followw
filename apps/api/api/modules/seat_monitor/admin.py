"""Seção "Monitor de vagas" do painel. Só números agregados: nunca lista alertas."""

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from api.core.config import settings as runtime
from api.db.main import DatabaseDep
from api.db.models import Classroom
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import get_courier
from api.modules.seat_monitor.models import (
    SeatAlert,
    SeatNotice,
    SeatState,
    SeatStatus,
    SeatTarget,
)
from api.modules.seat_monitor.monitor import ensure_status, purge, run_cycle

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> dict:
    keys = await get_courier().keys()

    async def read(session):
        settings = await config.load(session)
        status = await session.get(SeatStatus, 1)

        async def count(column) -> int:
            return await session.scalar(select(func.count(column))) or 0

        return {
            "settings": settings.model_dump(mode="json"),
            "open": settings.is_open(datetime.now(UTC)),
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
            "alerts": await count(SeatAlert.id),
            "targets": await count(SeatTarget.id),
            "subjects": await count(func.distinct(SeatTarget.subject_code)),
            "classes_read": await count(SeatState.number),
            "notices": await count(SeatNotice.alert_id),
            "last_started": status.last_started if status else None,
            "last_finished": status.last_finished if status else None,
            "units": status.units if status else 0,
            "failures": status.failures if status else 0,
            "opened": status.opened if status else 0,
            "sent": status.sent if status else 0,
            "error": status.error if status else None,
        }

    return await db.read(read)


@router.put("/settings", dependencies=[auth.require_permission("configure")])
async def update_settings(
    body: config.MonitorSettings, request: Request, db: DatabaseDep
) -> config.MonitorSettings:
    if body.starts_at and body.ends_at and body.ends_at <= body.starts_at:
        raise HTTPException(422, "O fim precisa ser depois do início.")
    if body.test_mode and runtime.environment == "production":
        raise HTTPException(422, "O modo de teste não existe em produção.")

    async def write(session):
        await config.save(session, body)
        await purge(session, body.period(datetime.now(UTC)))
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
            if not (await config.load(session)).testing():
                raise HTTPException(409, "Ligue o modo de teste para simular.")
            await ensure_status(session)
            status = await session.get(SeatStatus, 1)
            status.simulated = {**status.simulated, key: [vacancies, occupied]}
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


@router.post("/purge", dependencies=[auth.require_permission("configure")])
async def purge_all(request: Request, db: DatabaseDep) -> dict:
    async def write(session):
        removed = await purge(session, None)
        await log(session, "seat_monitor.purge", actor=request.state.admin)
        return {"removed": removed}

    return await db.write(write)
