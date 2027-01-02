from collections import defaultdict
from collections.abc import Collection

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from api.db.models import Course, Unit
from api.db.units import unit_ids

DEFAULT_SHIFT = "DIURNO"
# Sem o dado do perfil (turmas só trazem nome e unidade), o curso criado assume estes.
DEFAULT_DEGREE = "Bacharelado"
DEFAULT_MODALITY = "Presencial"


async def course_ids(
    session: AsyncSession,
    pairs: Collection[tuple[str | None, str | None]],
    shift: str | None = None,
    degree: str | None = None,
    *,
    modality: str | None = None,
    create_missing: bool = True,
) -> dict[tuple[str, str], int]:
    found = await find_courses(
        session, pairs, shift, degree, modality=modality, create_missing=create_missing
    )
    return {pair: course.id for pair, course in found.items()}


async def find_courses(
    session: AsyncSession,
    pairs: Collection[tuple[str | None, str | None]],
    shift: str | None = None,
    degree: str | None = None,
    *,
    modality: str | None = None,
    create_missing: bool = True,
) -> dict[tuple[str, str], Course]:
    """Os cursos por (nome, código da unidade); com `create_missing`, cria os ausentes."""
    wanted = {(name, unit) for name, unit in pairs if name and unit}
    units = await unit_ids(session, {unit for _, unit in wanted})
    keys = {(name, units[unit]): (name, unit) for name, unit in wanted if unit in units}
    if not keys:
        return {}

    found: dict[tuple[str, int], list[Course]] = defaultdict(list)
    for course in await session.scalars(
        select(Course)
        .where(
            Course.unit_id.in_({unit_id for _, unit_id in keys}),
            Course.name.in_({name for name, _ in keys}),
        )
        .order_by(Course.id)
    ):
        found[(course.name, course.unit_id)].append(course)

    created: list[Course] = []
    if create_missing:
        for key in keys:
            if not found[key]:
                name, unit_id = key
                course = Course(
                    name=name,
                    unit_id=unit_id,
                    shift=shift or DEFAULT_SHIFT,
                    degree=degree or DEFAULT_DEGREE,
                    modality=modality or DEFAULT_MODALITY,
                )
                session.add(course)
                found[key].append(course)
                created.append(course)
        if created:
            await session.flush()
            units_by_id = {
                unit.id: unit
                for unit in await session.scalars(
                    select(Unit).where(Unit.id.in_({c.unit_id for c in created}))
                )
            }
            for course in created:
                if (unit := units_by_id.get(course.unit_id)) is not None:
                    set_committed_value(course, "unit", unit)

    return {
        pair: _pick(found[key], shift, degree, modality)
        for key, pair in keys.items()
        if found[key]
    }


def _pick(
    courses: list[Course],
    shift: str | None,
    degree: str | None,
    modality: str | None = None,
) -> Course:
    """Entre cursos homônimos na unidade, o que mais combina com o que o perfil diz."""

    def priority(course: Course) -> tuple[bool, ...]:
        return (
            modality is not None and course.modality == modality,
            shift is not None and course.shift == shift,
            course.shift == DEFAULT_SHIFT,
            degree is not None and course.degree == degree,
            course.modality == DEFAULT_MODALITY,
        )

    # em empate vale o primeiro, na ordem do id
    return max(courses, key=priority)
