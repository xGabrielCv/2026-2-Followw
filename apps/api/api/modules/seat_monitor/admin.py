"""Seção "Monitor de vagas" do painel. Só números somados: não há como listar pessoas."""

from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select

from api.core.config import settings as runtime
from api.db.main import DatabaseDep
from api.db.models import Classroom, Subject, Unit
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import Courier
from api.modules.seat_monitor.models import SeatBox, SeatNotice, SeatState, SeatStatus
from api.modules.seat_monitor.monitor import (
    counts,
    ensure_status,
    purge,
    run_cycle,
)
from api.modules.seat_monitor.notice import SAMPLE, render
from api.modules.seat_monitor.router import offer_version, offered

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> dict:
    keys = await Courier().keys()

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
            .limit(500)
        )
        states = {
            (s.subject_code, s.number): s
            for s in await session.scalars(
                select(SeatState).where(SeatState.semester == semester)
            )
        }
        # Avisos agrupados por turma e momento: quantos saíram, nunca para quem.
        history = (
            await session.execute(
                select(
                    SeatNotice.subject_code,
                    SeatNotice.number,
                    SeatNotice.created_at,
                    func.count(),
                    func.count().filter(SeatNotice.status == "sent"),
                    func.count().filter(SeatNotice.status == "failed"),
                )
                .group_by(
                    SeatNotice.subject_code,
                    SeatNotice.number,
                    SeatNotice.created_at,
                )
                .order_by(SeatNotice.created_at.desc())
                .limit(100)
            )
        ).all()
        classes = []
        for code, number, name, unit, people in watched:
            # "qualquer turma" reúne as turmas lidas daquela matéria
            seen = [
                state
                for (subject, turma), state in states.items()
                if subject == code and number in ("", turma)
            ]
            latest = max(
                (state for state in seen if state.notified_at),
                key=lambda state: state.notified_at,
                default=None,
            )
            classes.append(
                {
                    "code": code,
                    "number": number,
                    "name": name,
                    "unit": unit,
                    "people": people,
                    "vacancies": sum(s.vacancies for s in seen) if seen else None,
                    "occupied": sum(s.occupied for s in seen) if seen else None,
                    "open": any(s.open for s in seen),
                    "seen_at": max((s.seen_at for s in seen), default=None),
                    "notified_at": latest.notified_at if latest else None,
                    "notified": latest.notified if latest else 0,
                }
            )
        calendar = await config.read_calendar(session)
        settings = current.settings
        next_check = None
        if current.open and not settings.collection_paused:
            next_check = now
            if status and status.last_started:
                next_check = max(
                    now,
                    status.last_started + timedelta(minutes=settings.interval_minutes),
                )
        offer_count, offer_updated = await offer_version(session, semester)
        return {
            "settings": settings.model_dump(mode="json"),
            "defaults": config.MonitorSettings().model_dump(mode="json"),
            "open": current.open,
            "in_window": current.in_window,
            "reading_hours": current.reading_hours,
            "now": now,
            "next_check": next_check,
            "last_notice": max(
                (s.notified_at for s in states.values() if s.notified_at),
                default=None,
            ),
            "semester": semester,
            "starts_at": current.window.starts_at,
            "ends_at": current.window.ends_at,
            "announced": config.announced(settings, calendar, now)._asdict(),
            "windows": [
                w._asdict()
                for w in config.calendar_windows(calendar, True)
                if w.ends_at > now
            ][:6],
            "offer": {"classes": offer_count, "updated_at": offer_updated},
            "test_allowed": runtime.environment != "production",
            "courier": bool(keys),
            "semesters": sorted(
                {s.semester for s in calendar.list_semesters()}
                | set(await session.scalars(select(Classroom.semester).distinct())),
                reverse=True,
            )[:10],
            **await counts(session),
            "watched": classes,
            "history": [
                {
                    "code": code,
                    "number": number,
                    "at": at,
                    "total": total,
                    "sent": sent,
                    "failed": failed,
                }
                for code, number, at, total, sent, failed in history[:30]
            ],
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
    if not body.announce_auto and (
        body.announce_starts_at
        and body.announce_ends_at
        and body.announce_ends_at <= body.announce_starts_at
    ):
        raise HTTPException(422, "O fim do aviso precisa ser depois do início.")
    if body.test_mode and runtime.environment == "production":
        raise HTTPException(422, "O modo de teste não existe em produção.")

    if body.read_until_hour <= body.read_from_hour:
        raise HTTPException(422, "O horário final de leitura precisa ser maior.")

    async def write(session):
        # A geração só muda pelo botão de apagar; um formulário antigo não a volta.
        body.generation = (await config.load(session)).generation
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


@router.get("/offer", dependencies=[auth.require_permission("operations")])
async def admin_offer(db: DatabaseDep) -> dict:
    """Oferta para escolher a turma da simulação, mesmo com o monitor fechado."""

    async def read(session):
        current = await config.current(session, datetime.now(UTC))
        semester = current.window.semester
        return {"semester": semester, "subjects": await offered(session, semester)}

    return await db.read(read)


@router.post("/run", dependencies=[auth.require_permission("operations")])
async def run_now(request: Request, db: DatabaseDep) -> dict:
    result = await run_cycle(force=True)

    async def write(session):
        await log(
            session,
            "seat_monitor.run",
            detail=f"resultado: {result}",
            actor=request.state.admin,
        )

    await db.write(write)
    return {"result": result}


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
            if not current.settings.testing() or not current.open:
                raise HTTPException(
                    409, "Ligue o monitor e o modo de teste para simular."
                )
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


class PurgeConfirm(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: Literal["APAGAR MONITOR"]


@router.post("/purge", dependencies=[auth.require_permission("configure")])
async def purge_all(body: PurgeConfirm, request: Request, db: DatabaseDep) -> dict:
    async def write(session):
        # Nova geração: os navegadores esquecem o código em vez de recadastrar.
        settings = await config.load(session)
        settings.generation += 1
        await config.save(session, settings)
        removed = await purge(session, None)
        await log(session, "seat_monitor.purge", actor=request.state.admin)
        return {"removed": removed}

    return await db.write(write)
