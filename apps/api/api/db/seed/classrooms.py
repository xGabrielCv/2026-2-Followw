import logging
import re
import uuid
from pathlib import Path

from sigaa_client import lookup_key
from sqlalchemy import select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.db.models import Classroom, Subject
from api.db.professors import (
    SeenProfessor,
    save_classroom_professors,
    save_professors,
)
from api.db.seed import DATA_DIR, read_csv, required, upsert
from api.logger import event
from api.modules.classrooms.repository import LessonRepository

CLASSROOMS_CSV = DATA_DIR / "classrooms.csv"
KEY = ("subject_code", "number", "semester")
# Horário e sala das gravadas mudam em `_refresh_places`, com cuidado pelas aulas já planejadas.
FIELDS = ("vacancies", "occupied", "offer_active")
_LOOKUP_BATCH = 1000

type ClassroomKey = tuple[str, str, str]


def _key(classroom: Classroom) -> ClassroomKey:
    return classroom.subject_code, classroom.number, classroom.semester


def read_classrooms(
    path: Path = CLASSROOMS_CSV,
) -> list[tuple[Classroom, list[str]]]:
    """As turmas do CSV (`subject_code,number,semester,schedule,room,vacancies,occupied,professors`) e os nomes dos docentes."""
    names: dict[ClassroomKey, list[str]] = {}

    def parse(row: dict[str, str]) -> Classroom:
        classroom = Classroom(
            subject_code=required(row, "subject_code", path).upper(),
            number=required(row, "number", path),
            semester=required(row, "semester", path),
            schedule=row["schedule"].strip() or None,
            room=row["room"].strip() or None,
            vacancies=int(row["vacancies"]) if row["vacancies"] else None,
            occupied=int(row["occupied"]) if row["occupied"] else None,
            offer_active=True,
        )
        names[_key(classroom)] = [
            name.strip() for name in row["professors"].split(";") if name.strip()
        ]
        return classroom

    classrooms = read_csv(path, parse, unique=(KEY,))
    return [(classroom, names[_key(classroom)]) for classroom in classrooms]


async def seed_classrooms(session: AsyncSession, path: Path = CLASSROOMS_CSV) -> None:
    subjects = set(await session.scalars(select(Subject.code)))
    read = read_classrooms(path)
    offer = [(c, names) for c, names in read if c.subject_code in subjects]
    if skipped := len(read) - len(offer):
        event("seed.classrooms_skipped", level=logging.WARNING, skipped_count=skipped)
    offered = {_key(c): (c.schedule, c.room) for c, _ in offer}
    await upsert(session, Classroom, [c for c, _ in offer], KEY, FIELDS)
    if offered:
        await _refresh_places(session, offered)
    if offer:
        await prune_public_classrooms(session, min(c.semester for c, _ in offer))

    # Turma sem docente no CSV fica com os da lista de participantes.
    named = {_key(c): names for c, names in offer if names}
    if not named:
        return
    columns = (Classroom.subject_code, Classroom.number, Classroom.semester)
    keys = list(named)
    ids: dict[ClassroomKey, uuid.UUID] = {}
    # Em lotes: um IN com todas as turmas estoura a pilha do Postgres.
    for start in range(0, len(keys), _LOOKUP_BATCH):
        rows = await session.execute(
            select(Classroom.id, *columns).where(
                tuple_(*columns).in_(keys[start : start + _LOOKUP_BATCH])
            )
        )
        ids.update(
            ((code, number, semester), id_) for id_, code, number, semester in rows
        )
    unique = {lookup_key(name): name for names in named.values() for name in names}
    seen = [SeenProfessor(name=name) for name in unique.values()]
    professors = dict(zip(unique, await save_professors(session, seen), strict=True))
    await save_classroom_professors(
        session,
        {
            ids[key]: [professors[lookup_key(name)] for name in names]
            for key, names in named.items()
        },
    )


def _weekly(schedule: str) -> list[str]:
    # A coleta antiga não trazia as datas de cada trecho; o sync traz. É o mesmo horário.
    return re.sub(r"\([^)]*\)|,", " ", schedule).split()


def _real_room(room: str | None) -> str | None:
    return None if room is None or room.casefold() == "a definir" else room


async def _refresh_places(
    session: AsyncSession, offered: dict[ClassroomKey, tuple[str | None, str | None]]
) -> None:
    """Traz horário e sala novos e encerra a turma retirada da oferta antes de as aulas começarem.

    Com as aulas em andamento, o horário de turma já planejada é do sync do aluno: trocá-lo aqui
    apagaria as aulas que ele acompanha.
    """
    calendar = await academic_calendar.read_calendar(session)
    day = academic_calendar.today()
    upcoming = {
        semester
        for semester in {key[2] for key in offered}
        if (entry := calendar.get_semester(semester)) is not None
        and day < entry.classes.start
    }
    moved = withdrawn = 0
    saved = await session.scalars(
        select(Classroom).where(Classroom.semester.in_({key[2] for key in offered}))
    )
    for classroom in saved:
        found = offered.get(_key(classroom))
        early = classroom.semester in upcoming
        if found is None:
            if early and classroom.offer_active:
                classroom.offer_active = False
                withdrawn += 1
            continue
        if not early and classroom.lessons_created_at is not None:
            continue
        schedule, room = found
        if schedule and _weekly(schedule) != _weekly(classroom.schedule or ""):
            classroom.schedule = schedule
            await LessonRepository(session).reset(classroom)
            moved += 1
        if (real := _real_room(room)) is not None:
            classroom.room = real
    await session.flush()
    if moved or withdrawn:
        event("seed.classrooms_moved", course_count=moved, skipped_count=withdrawn)


async def prune_public_classrooms(session: AsyncSession, oldest: str) -> None:
    """Encerra ofertas antigas sem apagar turmas, estatísticas ou referências comunitárias."""
    result = await session.execute(
        update(Classroom)
        .where(
            Classroom.semester < oldest,
            Classroom.offer_active.is_(True),
        )
        .values(offer_active=False)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount:
        event("seed.classrooms_pruned", pruned_count=result.rowcount)
