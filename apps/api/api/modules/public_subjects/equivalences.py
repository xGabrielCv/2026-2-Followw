"""O grafo público de equivalências entre matérias e os cursos que as têm na matriz.

Nada daqui é do aluno: o app cruza este grafo com o histórico no próprio aparelho.
"""

from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import (
    Course,
    Curriculum,
    CurriculumComponent,
    CurriculumEquivalence,
    Subject,
)


class EquivalenceCourse(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: int
    name: str
    shift: str | None
    unit: str | None


class EquivalenceSubject(BaseModel):
    model_config = ConfigDict(frozen=True)

    code: str
    name: str
    hours: int | None
    # `[["A", "B"], ["C"]]` é `(A E B) OU C`: a matéria vale se o aluno tem algum dos grupos.
    equivalences: list[list[str]]
    # Cursos que têm a matéria na matriz vigente, e os que a têm como obrigatória.
    courses: list[int]
    required_in: list[int] = Field(default_factory=list)
    # Regras que o SIGAA só aceita na matriz daquele curso, por id do curso.
    only_in: dict[int, list[list[str]]] = Field(default_factory=dict)


class EquivalenceMap(BaseModel):
    courses: list[EquivalenceCourse]
    subjects: list[EquivalenceSubject]


def _groups(value: object) -> list[list[str]]:
    if not isinstance(value, list):
        return []
    return [
        [str(code) for code in group]
        for group in value
        if isinstance(group, list) and group
    ]


# Quem não passa de seis semestres é área básica de ingresso, onde ninguém se forma.
_ENTRY_AREA_SEMESTERS = 6


async def _current_matrices(session: AsyncSession) -> list[UUID]:
    """A matriz ativa mais nova de cada curso que forma; duas somadas inflariam o total."""
    rows = await session.execute(
        select(
            Curriculum.id,
            Curriculum.course_id,
            Curriculum.max_semesters,
            Course.degree,
        )
        .join(Course, Course.id == Curriculum.course_id)
        .where(Curriculum.active.is_(True))
        .order_by(Curriculum.valid_from, Curriculum.sigaa_id)
    )
    chosen = {
        course_id: matrix
        for matrix, course_id, semesters, degree in rows
        if not semesters
        or semesters > _ENTRY_AREA_SEMESTERS
        or degree.startswith("Tecn")
    }
    return list(chosen.values())


async def equivalence_map(session: AsyncSession) -> EquivalenceMap:
    rows = (
        await session.execute(
            select(Subject.code, Subject.name, Subject.hours, Subject.equivalences)
        )
    ).all()
    groups = {code: _groups(value) for code, _, _, value in rows}
    info = {code: (name, hours) for code, name, hours, _ in rows}

    current = await _current_matrices(session)
    pairs = (
        await session.execute(
            select(
                CurriculumComponent.subject_code,
                CurriculumComponent.kind,
                Curriculum.course_id,
            )
            .join(Curriculum, Curriculum.id == CurriculumComponent.curriculum_id)
            .where(Curriculum.id.in_(current))
        )
    ).all()
    courses_of: dict[str, set[int]] = {}
    required_of: dict[str, set[int]] = {}
    for code, kind, course_id in pairs:
        courses_of.setdefault(code, set()).add(course_id)
        if kind == "required":
            required_of.setdefault(code, set()).add(course_id)
    specific_rows = (
        await session.execute(
            select(
                CurriculumEquivalence.subject_code,
                Curriculum.course_id,
                CurriculumEquivalence.equivalences,
            )
            .join(Curriculum, Curriculum.id == CurriculumEquivalence.curriculum_id)
            .where(Curriculum.id.in_(current))
            .order_by(CurriculumEquivalence.subject_code, Curriculum.course_id)
        )
    ).all()
    only_in: dict[str, dict[int, list[list[str]]]] = {}
    for code, course_id, value in specific_rows:
        known = only_in.setdefault(code, {}).setdefault(course_id, [])
        known.extend(group for group in _groups(value) if group not in known)
    # Entra quem tem equivalência, quem é citado numa e quem está em alguma matriz ativa: assim a
    # mesma matéria cursada em outro curso também aparece.
    involved = {code for code, found in groups.items() if found} | set(courses_of)
    involved |= {item for found in groups.values() for group in found for item in group}
    involved |= {
        item
        for rules in only_in.values()
        for found in rules.values()
        for group in found
        for item in group
    }
    used = {course for items in courses_of.values() for course in items}
    courses = (
        await session.execute(
            select(Course).where(Course.id.in_(used)).order_by(Course.name, Course.id)
        )
    ).scalars()
    return EquivalenceMap(
        courses=[
            EquivalenceCourse(
                id=course.id,
                name=course.name,
                shift=course.shift,
                unit=course.unit.code or course.unit.name if course.unit else None,
            )
            for course in courses
        ],
        subjects=[
            EquivalenceSubject(
                code=code,
                name=info[code][0] if code in info else code,
                hours=info[code][1] if code in info else None,
                equivalences=groups.get(code, []),
                courses=sorted(courses_of.get(code, ())),
                required_in=sorted(required_of.get(code, ())),
                only_in=only_in.get(code, {}),
            )
            for code in sorted(involved)
        ],
    )
