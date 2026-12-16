"""Uma consulta por unidade, um evento por abertura, um aviso por interessado.

O custo no SIGAA depende das unidades monitoradas, nunca do número de pessoas. Só a busca pública
de turmas, sem login.
"""

import asyncio
import hmac
import logging
from datetime import UTC, datetime, timedelta
from typing import NamedTuple
from zoneinfo import ZoneInfo

import httpx
from sigaa_client import SigaaError, SigaaPublicClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from api.cookies import derive_key
from api.db.context import use_context
from api.db.main import Database, async_session
from api.db.models import Classroom, Subject
from api.logger import event
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import get_courier
from api.modules.seat_monitor.models import (
    SeatAlert,
    SeatNotice,
    SeatState,
    SeatStatus,
    SeatTarget,
)

SCOPE = "seat_monitor"
PAGE = "/monitor-de-vagas"
REQUEST_GAP = 1.0
CONFIRM_AFTER = 8.0
NOTICE_TTL = timedelta(minutes=30)
MAX_ATTEMPTS = 4
_BRASILIA = ZoneInfo("America/Sao_Paulo")


class Seats(NamedTuple):
    vacancies: int
    occupied: int

    @property
    def open(self) -> bool:
        # Turma acima da capacidade é lotada, não "desconhecida": ao abrir vaga ela avisa.
        return self.occupied < self.vacancies


type ClassKey = tuple[str, str]


def database() -> Database:
    return Database(async_session)


def stop_token(alert_id: str) -> str:
    """Vai dentro do aviso: permite parar de receber mesmo sem o código."""
    digest = hmac.digest(derive_key("followw:seat-stop"), alert_id.encode(), "sha256")
    return f"{alert_id}.{digest.hex()}"


class PublicSource:
    """Busca pública do SIGAA, uma unidade por vez."""

    async def observe(
        self, units: dict[int, set[str]], semester: str
    ) -> tuple[dict[ClassKey, Seats], int]:
        year, period = (int(part) for part in semester.split("."))
        found: dict[ClassKey, Seats] = {}
        failures = streak = 0
        async with SigaaPublicClient(timeout=30) as client:
            for unit, codes in units.items():
                try:
                    rows = await client.classrooms.search(
                        unit, year=year, period=period
                    )
                except (SigaaError, httpx.HTTPError, OSError, TimeoutError) as error:
                    failures += 1
                    streak += 1
                    event(
                        "seat_monitor.unit_failed",
                        level=logging.WARNING,
                        error_type=type(error).__name__,
                    )
                    # Três falhas seguidas: a origem está mal; não insiste.
                    if streak >= 3:
                        break
                    continue
                streak = 0
                for row in rows:
                    code = row.subject.code
                    if code in codes and None not in (row.vacancies, row.occupied):
                        found[code, row.number] = Seats(row.vacancies, row.occupied)
                await asyncio.sleep(REQUEST_GAP)
        return found, failures


class SimulatedSource:
    """Modo de teste: o catálogo guardado mais as vagas forjadas pelo painel."""

    async def observe(
        self, units: dict[int, set[str]], semester: str
    ) -> tuple[dict[ClassKey, Seats], int]:
        codes = set().union(*units.values()) if units else set()

        async def read(session):
            rows = await session.execute(
                select(
                    Classroom.subject_code,
                    Classroom.number,
                    Classroom.vacancies,
                    Classroom.occupied,
                ).where(
                    Classroom.subject_code.in_(codes), Classroom.semester == semester
                )
            )
            status = await session.get(SeatStatus, 1)
            return rows.all(), dict(status.simulated) if status else {}

        with use_context(scope=SCOPE):
            rows, forged = await database().read(read)
        found = {
            (code, number): Seats(vacancies, occupied)
            for code, number, vacancies, occupied in rows
            if vacancies is not None and occupied is not None
        }
        for key, (vacancies, occupied) in forged.items():
            code, number = key.split("|")
            if code in codes:
                found[code, number] = Seats(vacancies, occupied)
        return found, 0


async def semester_of(session, settings: config.MonitorSettings) -> str:
    if settings.semester:
        return settings.semester
    latest = await session.scalar(
        select(func.max(Classroom.semester)).where(
            Classroom.offer_active, Classroom.semester.like("%.2")
        )
    )
    return latest or "2026.2"


async def purge(session, period: str | None) -> int:
    """Fora do período não sobra nada: alertas, turmas escolhidas, avisos e vagas lidas."""
    stale = SeatAlert.period != period if period else SeatAlert.id.is_not(None)
    removed = (
        await session.scalars(delete(SeatAlert).where(stale).returning(SeatAlert.id))
    ).all()
    if period is None:
        await session.execute(delete(SeatState))
        await session.execute(update(SeatStatus).values(simulated={}))
    return len(removed)


async def ensure_status(session) -> None:
    await session.execute(
        insert(SeatStatus)
        .values(id=1, units=0, failures=0, opened=0, sent=0, simulated={})
        .on_conflict_do_nothing(index_elements=["id"])
    )


async def _claim(session, now: datetime, interval: int, force: bool) -> bool:
    """Concessão no banco: só um processo consulta por vez."""
    await ensure_status(session)
    conditions = [
        SeatStatus.id == 1,
        SeatStatus.lease_until.is_(None) | (SeatStatus.lease_until < now),
    ]
    if not force:
        conditions.append(
            SeatStatus.last_started.is_(None)
            | (SeatStatus.last_started <= now - timedelta(minutes=interval))
        )
    result = await session.execute(
        update(SeatStatus)
        .where(*conditions)
        .values(lease_until=now + timedelta(minutes=10), last_started=now)
        .returning(SeatStatus.id)
    )
    return result.first() is not None


async def _watched(session, period: str) -> dict[int, set[str]]:
    rows = await session.execute(
        select(Subject.unit_id, Subject.code)
        .join(SeatTarget, SeatTarget.subject_code == Subject.code)
        .join(SeatAlert, SeatAlert.id == SeatTarget.alert_id)
        .where(
            SeatAlert.period == period,
            SeatAlert.paused.is_(False),
            SeatTarget.enabled,
            Subject.unit_id.is_not(None),
        )
        .distinct()
    )
    units: dict[int, set[str]] = {}
    for unit, code in rows:
        units.setdefault(unit, set()).add(code)
    return units


async def _queue(
    session, key: ClassKey, cycle: int, period: str, silence: int, now: datetime
) -> None:
    code, number = key
    recent = select(SeatNotice.alert_id).where(
        SeatNotice.subject_code == code,
        SeatNotice.number == number,
        SeatNotice.created_at > now - timedelta(minutes=silence),
    )
    alerts = await session.scalars(
        select(SeatAlert.id)
        .join(SeatTarget, SeatTarget.alert_id == SeatAlert.id)
        .where(
            SeatTarget.subject_code == code,
            SeatTarget.number.in_(("", number)),
            SeatTarget.enabled,
            SeatAlert.period == period,
            SeatAlert.paused.is_(False),
            SeatAlert.id.not_in(recent),
        )
        .distinct()
    )
    rows = [
        {
            "alert_id": alert,
            "subject_code": code,
            "number": number,
            "cycle": cycle,
            "created_at": now,
            "status": "pending",
            "attempts": 0,
        }
        for alert in alerts
    ]
    if rows:
        await session.execute(insert(SeatNotice).values(rows).on_conflict_do_nothing())


async def _record(
    session,
    semester: str,
    seen: dict[ClassKey, Seats],
    settings: config.MonitorSettings,
    period: str,
    now: datetime,
) -> int:
    """Primeira leitura só cria a base; aviso sai na passagem de lotada para com vaga."""
    states = {
        (row.subject_code, row.number): row
        for row in await session.scalars(
            select(SeatState).where(SeatState.semester == semester)
        )
    }
    opened = 0
    for key, seats in seen.items():
        state = states.get(key)
        if state is None:
            session.add(
                SeatState(
                    subject_code=key[0],
                    number=key[1],
                    semester=semester,
                    vacancies=seats.vacancies,
                    occupied=seats.occupied,
                    open=seats.open,
                    cycle=0,
                    seen_at=now,
                )
            )
            continue
        if seats.open and not state.open:
            state.cycle += 1
            opened += 1
            await _queue(
                session, key, state.cycle, period, settings.silence_minutes, now
            )
        state.vacancies, state.occupied = seats
        state.open, state.seen_at = seats.open, now
    return opened


async def _newly_open(
    session, semester: str, seen: dict[ClassKey, Seats]
) -> set[ClassKey]:
    rows = await session.execute(
        select(SeatState.subject_code, SeatState.number).where(
            SeatState.semester == semester, SeatState.open.is_(False)
        )
    )
    closed = {(code, number) for code, number in rows}
    return {key for key, seats in seen.items() if seats.open and key in closed}


async def deliver(courier=None) -> int:
    """Envia o que está na fila. Envelope morto apaga o alerta inteiro.

    Cada aviso é reservado antes do envio: dois processos nunca mandam o mesmo, e um envio de
    resultado incerto (queda no meio) não é repetido.
    """
    courier = courier or get_courier()
    now = datetime.now(UTC)

    async def claim(session):
        settings = await config.load(session)
        if settings.sending_paused:
            return []
        rows = await session.execute(
            select(SeatNotice, SeatAlert.ticket, Subject.name)
            .join(SeatAlert, SeatAlert.id == SeatNotice.alert_id)
            .join(Subject, Subject.code == SeatNotice.subject_code)
            .where(
                SeatNotice.status == "pending",
                SeatNotice.created_at > now - NOTICE_TTL,
                SeatAlert.paused.is_(False),
            )
            .limit(500)
            .with_for_update(of=SeatNotice, skip_locked=True)
        )
        rows = rows.all()
        for notice, _, _ in rows:
            notice.status = "sending"
        return [
            (
                (n.alert_id, n.subject_code, n.number, n.cycle),
                n.attempts,
                ticket,
                name,
                n.created_at,
            )
            for n, ticket, name in rows
        ]

    with use_context(scope=SCOPE):
        pending = await database().write(claim)
    if not pending:
        return 0
    limit = asyncio.Semaphore(8)

    async def send(key, ticket: str, name: str, at: datetime) -> str:
        alert_id, code, number, _ = key
        async with limit:
            return await courier.deliver(
                ticket,
                {
                    "title": f"Vaga aberta: {code} turma {number}",
                    "body": f"{name}. Vista às {at.astimezone(_BRASILIA):%H:%M}. "
                    "Matricule-se no SIGAA; o aviso não garante a vaga.",
                    "url": PAGE,
                    "tag": f"vaga-{code}-{number}",
                    "stop": stop_token(str(alert_id)),
                },
            )

    results = await asyncio.gather(
        *(send(key, ticket, name, at) for key, _, ticket, name, at in pending)
    )

    async def write(session):
        for (key, attempts, *_), result in zip(pending, results, strict=True):
            alert_id, code, number, cycle = key
            if result == "gone":
                await session.execute(delete(SeatAlert).where(SeatAlert.id == alert_id))
                continue
            status = "sent" if result == "sent" else "pending"
            if status == "pending" and (
                result == "refused" or attempts + 1 >= MAX_ATTEMPTS
            ):
                status = "failed"
            await session.execute(
                update(SeatNotice)
                .where(
                    SeatNotice.alert_id == alert_id,
                    SeatNotice.subject_code == code,
                    SeatNotice.number == number,
                    SeatNotice.cycle == cycle,
                )
                .values(status=status, attempts=attempts + 1)
            )

    with use_context(scope=SCOPE):
        await database().write(write)
    return sum(result == "sent" for result in results)


async def run_cycle(*, force: bool = False, source=None, courier=None) -> str:
    """Um ciclo completo. Devolve `closed`, `waiting`, `paused`, `idle` ou `ran`."""
    now = datetime.now(UTC)

    async def prepare(session):
        settings = await config.load(session)
        period = settings.period(now)
        await purge(session, period)
        if period is None:
            return "closed", settings, period, "", {}
        if settings.collection_paused:
            return "paused", settings, period, "", {}
        if not await _claim(session, now, settings.interval_minutes, force):
            return "waiting", settings, period, "", {}
        semester = await semester_of(session, settings)
        return "ran", settings, period, semester, await _watched(session, period)

    with use_context(scope=SCOPE):
        outcome, settings, period, semester, units = await database().write(prepare)
    if outcome != "ran":
        return outcome
    source = source or (SimulatedSource() if settings.testing() else PublicSource())
    failures, error, opened = 0, None, 0
    try:
        if units:
            seen, failures = await source.observe(units, semester)
            with use_context(scope=SCOPE):
                candidates = await database().read(
                    lambda session: _newly_open(session, semester, seen)
                )
            if candidates:
                # Confirma antes de avisar: relê só as unidades com vaga nova.
                await asyncio.sleep(0 if settings.testing() else CONFIRM_AFTER)
                codes = {code for code, _ in candidates}
                again, _ = await source.observe(
                    {u: c & codes for u, c in units.items() if c & codes}, semester
                )
                for key in candidates:
                    if key not in again or not again[key].open:
                        seen.pop(key, None)
            with use_context(scope=SCOPE):
                opened = await database().write(
                    lambda session: _record(
                        session, semester, seen, settings, period, datetime.now(UTC)
                    )
                )
    except Exception as failure:  # noqa: BLE001 — o ciclo nunca derruba a API
        error = type(failure).__name__
        event("seat_monitor.cycle_failed", level=logging.WARNING, error_type=error)
    sent = await deliver(courier)

    async def finish(session):
        await session.execute(
            update(SeatStatus)
            .where(SeatStatus.id == 1)
            .values(
                lease_until=None,
                last_finished=datetime.now(UTC),
                units=len(units),
                failures=failures,
                opened=opened,
                sent=sent,
                error=error,
            )
        )

    with use_context(scope=SCOPE):
        await database().write(finish)
    return "ran" if units else "idle"


async def monitor_loop(tick: float = 15) -> None:
    while True:
        await asyncio.sleep(tick)
        try:
            # Fora do ciclo, só reenvia o que ficou pendente.
            if await run_cycle() == "waiting":
                await deliver()
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            event(
                "seat_monitor.tick_failed",
                level=logging.WARNING,
                error_type=type(error).__name__,
            )
