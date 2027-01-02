"""Uma consulta por departamento, um evento por abertura, um aviso por interessado.

O SIGAA público só busca turmas por departamento. O monitor consulta apenas os departamentos que
têm turma acompanhada, uma vez cada, não importa quantas pessoas acompanhem a mesma turma, e guarda
só as turmas pedidas.
"""

import asyncio
import hmac
import logging
import random
import time
from collections import Counter
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

import httpx
from sigaa_client import SigaaError, SigaaPublicClient
from sqlalchemy import delete, func, select, text, tuple_, update
from sqlalchemy.dialects.postgresql import insert

from api.cookies import derive_key
from api.db.context import use_context
from api.db.main import Database, async_session
from api.db.models import Classroom, Subject
from api.logger import event
from api.modules.seat_monitor import settings as config
from api.modules.seat_monitor.courier import Courier
from api.modules.seat_monitor.models import (
    SeatBox,
    SeatNotice,
    SeatState,
    SeatStatus,
    SeatVault,
)
from api.modules.seat_monitor.notice import (
    describe_schedule,
    render,
    seats_text,
    title_case,
)

SCOPE = "seat_monitor"
PAGE = "/monitor-de-vagas"
MAX_FAILURE_STREAK = 3


class Seats(NamedTuple):
    vacancies: int
    occupied: int

    @property
    def open(self) -> bool:
        # Turma acima da capacidade (71 em 70) é lotada: só avisa quando ocupadas < ofertadas.
        return self.occupied < self.vacancies


type ClassKey = tuple[str, str]


def database() -> Database:
    return Database(async_session)


def stop_token(box_id: str) -> str:
    """Vai dentro do aviso: permite parar aquela turma mesmo sem o código."""
    digest = hmac.digest(derive_key("followw:seat-stop"), box_id.encode(), "sha256")
    return f"{box_id}.{digest.hex()}"


class PublicSource:
    """Busca pública do SIGAA, com alguns trabalhadores, cada um com a própria sessão."""

    def __init__(
        self, workers: int = 1, gap: float = 1.0, client=SigaaPublicClient
    ) -> None:
        self.workers, self.gap, self.client = workers, gap, client

    async def observe(
        self, units: dict[int, set[str]], semester: str
    ) -> tuple[dict[ClassKey, Seats], int]:
        year, period = (int(part) for part in semester.split("."))
        pending = list(units.items())
        found: dict[ClassKey, Seats] = {}
        failures = streak = 0

        async def work() -> None:
            nonlocal failures, streak
            async with self.client(timeout=30) as client:
                # Três falhas seguidas: a origem está mal; ninguém insiste.
                while pending and streak < MAX_FAILURE_STREAK:
                    unit, codes = pending.pop()
                    try:
                        rows = await client.classrooms.search(
                            unit, year=year, period=period
                        )
                    except (
                        SigaaError,
                        httpx.HTTPError,
                        OSError,
                        TimeoutError,
                    ) as error:
                        failures += 1
                        streak += 1
                        event(
                            "seat_monitor.unit_failed",
                            level=logging.WARNING,
                            error_type=type(error).__name__,
                        )
                    else:
                        streak = 0
                        for row in rows:
                            code = row.subject.code
                            if code in codes and None not in (
                                row.vacancies,
                                row.occupied,
                            ):
                                found[code, row.number] = Seats(
                                    row.vacancies, row.occupied
                                )
                    await asyncio.sleep(self.gap)

        async with asyncio.TaskGroup() as group:
            for _ in range(min(self.workers, len(pending))):
                group.create_task(work())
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
            if "|" not in key:
                continue
            code, number = key.split("|", 1)
            if code in codes:
                found[code, number] = Seats(vacancies, occupied)
        return found, 0


async def purge(session, period: str | None) -> int:
    """Fora do período não sobra nada: caixas, cofres, avisos e vagas lidas."""
    stale_box = SeatBox.period != period if period else SeatBox.id.is_not(None)
    stale_vault = (
        SeatVault.period != period if period else SeatVault.verifier.is_not(None)
    )
    removed = (
        await session.scalars(delete(SeatBox).where(stale_box).returning(SeatBox.id))
    ).all()
    await session.execute(delete(SeatVault).where(stale_vault))
    if removed:
        await session.execute(delete(SeatNotice).where(SeatNotice.box_id.in_(removed)))
    if period is None:
        await session.execute(delete(SeatNotice))
        await session.execute(delete(SeatState))
        await session.execute(update(SeatStatus).values(simulated={}))
    return len(removed)


async def remove_box(session, *conditions) -> None:
    removed = (
        await session.scalars(delete(SeatBox).where(*conditions).returning(SeatBox.id))
    ).all()
    if removed:
        await session.execute(delete(SeatNotice).where(SeatNotice.box_id.in_(removed)))


async def shuffle(session) -> None:
    """Regrava as caixas em ordem aleatória, numa só transação.

    O banco lembra qual linha foi criada junto de qual (número da transação e posição). Depois
    disto, todas têm a mesma transação e uma ordem sorteada: não dá para saber quais eram de uma
    mesma pessoa.
    """
    for model in (SeatBox, SeatVault):
        table = model.__tablename__
        mixed = await session.scalar(
            text(f"SELECT count(DISTINCT xmin::text) > 1 FROM {table}")
        )
        if not mixed:
            continue
        columns = [column.key for column in model.__table__.columns]
        result = await session.execute(
            delete(model).returning(*model.__table__.columns)
        )
        rows = [dict(zip(columns, row, strict=True)) for row in result]
        random.SystemRandom().shuffle(rows)
        await session.execute(insert(model), rows)


async def ensure_status(session) -> None:
    await session.execute(
        insert(SeatStatus)
        .values(
            id=1,
            units=0,
            workers=0,
            duration_ms=0,
            classes=0,
            failures=0,
            opened=0,
            sent=0,
            simulated={},
        )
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
        .join(SeatBox, SeatBox.subject_code == Subject.code)
        .where(SeatBox.period == period, Subject.unit_id.is_not(None))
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
    recent = select(SeatNotice.box_id).where(
        SeatNotice.subject_code == code,
        SeatNotice.number == number,
        SeatNotice.created_at > now - timedelta(minutes=silence),
    )
    boxes = await session.scalars(
        select(SeatBox.id).where(
            SeatBox.subject_code == code,
            SeatBox.number.in_(("", number)),
            SeatBox.period == period,
            SeatBox.id.not_in(recent),
        )
    )
    rows = [
        {
            "box_id": box,
            "subject_code": code,
            "number": number,
            "cycle": cycle,
            "created_at": now,
            "status": "pending",
            "attempts": 0,
        }
        for box in boxes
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
    seen_codes = {code for code, _ in seen}
    states = (
        {
            (row.subject_code, row.number): row
            for row in await session.scalars(
                select(SeatState).where(
                    SeatState.semester == semester,
                    SeatState.subject_code.in_(seen_codes),
                )
            )
        }
        if seen_codes
        else {}
    )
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
        became_open = seats.open and not state.open
        state.vacancies, state.occupied = seats
        state.open, state.seen_at = seats.open, now
        if became_open:
            state.cycle += 1
            opened += 1
            await session.flush()
            await _queue(
                session, key, state.cycle, period, settings.silence_minutes, now
            )
    return opened


async def _closed(session, semester: str) -> set[ClassKey]:
    rows = await session.execute(
        select(SeatState.subject_code, SeatState.number).where(
            SeatState.semester == semester, SeatState.open.is_(False)
        )
    )
    return {(code, number) for code, number in rows}


async def _newly_open(
    session, semester: str, seen: dict[ClassKey, Seats]
) -> set[ClassKey]:
    closed = await _closed(session, semester)
    return {key for key, seats in seen.items() if seats.open and key in closed}


async def _messages(
    session, settings: config.MonitorSettings, semester: str, notices: list
) -> list[dict[str, str]]:
    codes = {notice.subject_code for notice, _ in notices}
    names = dict(
        (
            await session.execute(
                select(Subject.code, Subject.name).where(Subject.code.in_(codes))
            )
        ).all()
    )
    classes = {
        (row.subject_code, row.number): row
        for row in await session.scalars(
            select(Classroom).where(
                Classroom.subject_code.in_(codes), Classroom.semester == semester
            )
        )
    }
    states = {
        (row.subject_code, row.number): row
        for row in await session.scalars(
            select(SeatState).where(
                SeatState.semester == semester, SeatState.subject_code.in_(codes)
            )
        )
    }
    messages = []
    for notice, _ in notices:
        key = (notice.subject_code, notice.number)
        row, state = classes.get(key), states.get(key)
        values = {
            "materia": title_case(names.get(notice.subject_code, notice.subject_code)),
            "codigo": notice.subject_code,
            "turma": notice.number,
            "vagas": seats_text(state.vacancies, state.occupied) if state else "1 vaga",
            "horario": describe_schedule(row.schedule) if row else "",
            "professor": ", ".join(title_case(p.name) for p in row.professors)
            if row
            else "",
            "hora": f"{notice.created_at.astimezone(config.BRASILIA):%H:%M}",
        }
        messages.append(
            {
                "title": render(settings.notice_title, values)[:80],
                "body": render(settings.notice_body, values)[:240],
                "url": PAGE,
                "tag": f"vaga-{key[0]}-{key[1]}",
                "stop": stop_token(str(notice.box_id)),
            }
        )
    return messages


async def deliver(courier=None) -> int:
    """Envia o que está na fila. Envelope morto apaga a caixa.

    Cada aviso é reservado antes do envio: dois processos nunca mandam o mesmo, e um envio de
    resultado incerto (queda no meio) não é repetido.
    """
    courier = courier or Courier()
    now = datetime.now(UTC)

    async def claim(session):
        current = await config.current(session, now)
        settings = current.settings
        if settings.sending_paused or not current.open:
            return [], settings, current.window.semester
        ttl = timedelta(minutes=settings.notice_ttl_minutes)
        rows = (
            await session.execute(
                select(SeatNotice, SeatBox.ticket)
                .join(SeatBox, SeatBox.id == SeatNotice.box_id)
                .where(
                    SeatNotice.status == "pending", SeatNotice.created_at > now - ttl
                )
                .limit(500)
                .with_for_update(of=SeatNotice, skip_locked=True)
            )
        ).all()
        if not rows:
            return [], settings, current.window.semester
        # A vaga pode ter sido tomada antes de um reenvio: aviso velho não sai.
        gone = await _closed(session, current.window.semester)
        stale = [n for n, _ in rows if (n.subject_code, n.number) in gone]
        for notice in stale:
            notice.status = "expired"
        rows = [(n, t) for n, t in rows if n.status != "expired"]
        if not rows:
            return [], settings, current.window.semester
        for notice, _ in rows:
            notice.status = "sending"
        messages = await _messages(session, settings, current.window.semester, rows)
        claimed = [
            (
                (n.box_id, n.subject_code, n.number, n.cycle),
                n.attempts,
                ticket,
                message,
            )
            for (n, ticket), message in zip(rows, messages, strict=True)
        ]
        return claimed, settings, current.window.semester

    with use_context(scope=SCOPE):
        pending, settings, semester = await database().write(claim)
    if not pending:
        return 0
    limit = asyncio.Semaphore(8)

    async def send(ticket: str, message: dict[str, str]) -> str:
        async with limit:
            return await courier.deliver(
                ticket, message, ttl=settings.notice_ttl_minutes * 60
            )

    results = await asyncio.gather(
        *(send(ticket, message) for _, _, ticket, message in pending)
    )

    async def write(session):
        delivered = Counter(
            (key[1], key[2])
            for (key, *_), result in zip(pending, results, strict=True)
            if result == "sent"
        )
        if delivered:
            keys = list(delivered.keys())
            existing_states = {
                (row.subject_code, row.number): row
                for row in await session.scalars(
                    select(SeatState).where(
                        SeatState.semester == semester,
                        tuple_(SeatState.subject_code, SeatState.number).in_(keys),
                    )
                )
            }
            for pair, total in delivered.items():
                state = existing_states.get(pair)
                if state is None:
                    continue
                # no mesmo ciclo os envios se somam; um ciclo novo recomeça a conta
                recent = state.notified_at and now - state.notified_at < timedelta(
                    minutes=settings.interval_minutes
                )
                state.notified = total + (state.notified if recent else 0)
                state.notified_at = now
        gone_boxes: set = set()
        grouped_updates: dict[tuple[str, int], list[tuple]] = {}
        for (key, attempts, *_), result in zip(pending, results, strict=True):
            box_id, code, number, cycle = key
            if result == "gone":
                gone_boxes.add(box_id)
                continue
            status = "sent" if result == "sent" else "pending"
            if status == "pending" and (
                result == "refused" or attempts + 1 >= settings.max_attempts
            ):
                status = "failed"
            grouped_updates.setdefault((status, attempts + 1), []).append(
                (box_id, code, number, cycle)
            )
        if gone_boxes:
            await remove_box(session, SeatBox.id.in_(gone_boxes))
        for (status, next_attempts), notice_keys in grouped_updates.items():
            await session.execute(
                update(SeatNotice)
                .where(
                    tuple_(
                        SeatNotice.box_id,
                        SeatNotice.subject_code,
                        SeatNotice.number,
                        SeatNotice.cycle,
                    ).in_(notice_keys)
                )
                .values(status=status, attempts=next_attempts)
            )

    with use_context(scope=SCOPE):
        await database().write(write)
    return sum(result == "sent" for result in results)


async def run_cycle(*, force: bool = False, source=None, courier=None) -> str:
    """Um ciclo completo. Devolve `closed`, `waiting`, `paused`, `idle` ou `ran`."""
    now = datetime.now(UTC)

    async def prepare(session):
        current = await config.current(session, now)
        if current.period is None or not current.settings.enabled:
            has_rows = (
                await session.scalar(select(SeatBox.id).limit(1)) is not None
                or await session.scalar(select(SeatVault.id).limit(1)) is not None
                or await session.scalar(select(SeatNotice.box_id).limit(1)) is not None
                or await session.scalar(select(SeatState.subject_code).limit(1))
                is not None
            )
            if not has_rows:
                return (
                    ("closed" if current.period is None else "disabled"),
                    current,
                    {},
                )
        # Embaralhar regrava as linhas. Sem esta trava, um "parar de acompanhar" feito no mesmo
        # instante apagaria a linha antiga e deixaria a regravada. Vem antes de qualquer escrita.
        await session.execute(
            text("LOCK TABLE seat_boxes, seat_vaults IN SHARE ROW EXCLUSIVE MODE")
        )
        await purge(session, current.period)
        if current.period is None:
            return "closed", current, {}
        if not current.settings.enabled:
            return "disabled", current, {}
        await shuffle(session)
        if current.settings.collection_paused or (
            not current.reading_hours and not current.settings.testing()
        ):
            return "paused", current, {}
        if not await _claim(session, now, current.settings.interval_minutes, force):
            return "waiting", current, {}
        return "ran", current, await _watched(session, current.period)

    with use_context(scope=SCOPE):
        outcome, current, units = await database().write(prepare)
    if outcome != "ran":
        return outcome
    settings, period, semester = (
        current.settings,
        current.period,
        current.window.semester,
    )
    testing = settings.testing()
    source = source or (
        SimulatedSource()
        if testing
        else PublicSource(settings.workers, settings.request_gap_ms / 1000)
    )
    failures, error, opened, classes, sent = 0, None, 0, 0, 0
    started = time.monotonic()
    try:
        if units:
            seen, failures = await source.observe(units, semester)
            classes = len(seen)
            with use_context(scope=SCOPE):
                candidates = await database().read(
                    lambda session: _newly_open(session, semester, seen)
                )
            if candidates:
                # Confirma antes de avisar: relê só os departamentos com vaga nova.
                await asyncio.sleep(0 if testing else settings.confirm_seconds)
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
        duration = int((time.monotonic() - started) * 1000)
        sent = await deliver(courier)
    except Exception as failure:  # noqa: BLE001 — o ciclo nunca derruba a API e sempre libera a trava
        error = type(failure).__name__
        event("seat_monitor.cycle_failed", level=logging.WARNING, error_type=error)
    duration = int((time.monotonic() - started) * 1000)

    async def finish(session):
        await session.execute(
            update(SeatStatus)
            .where(SeatStatus.id == 1)
            .values(
                lease_until=None,
                last_finished=datetime.now(UTC),
                units=len(units),
                workers=min(settings.workers, len(units)),
                duration_ms=duration,
                classes=classes,
                failures=failures,
                opened=opened,
                sent=sent,
                error=error,
            )
        )

    with use_context(scope=SCOPE):
        await database().write(finish)
    return "ran" if units else "idle"


async def counts(session) -> dict[str, int]:
    async def count(column) -> int:
        return await session.scalar(select(func.count(column))) or 0

    return {
        "people": await count(SeatVault.verifier),
        "boxes": await count(SeatBox.id),
        "subjects": await count(func.distinct(SeatBox.subject_code)),
        "notices": await count(SeatNotice.box_id),
    }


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
