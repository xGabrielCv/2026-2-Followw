"""Matrizes curriculares no painel: o que foi coletado, o que o app exibe e o que conferir."""

import uuid
from collections import defaultdict
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.academic_calendar import parse_semester
from api.db.main import DatabaseDep
from api.db.models import Course, Curriculum, CurriculumComponent, Subject
from api.modules.admin import auth
from api.modules.public_courses.service import (
    by_shift,
    curriculum_options,
    preferred_revision,
)
from api.modules.sync import sources

router = APIRouter()

SIGAA_CURRICULA = "https://sigaa.unb.br/sigaa/public/curso/curriculo.jsf?lc=pt_BR&id={}"
# Ingressos simulados para dizer quando cada matriz é a escolhida sozinha.
FIRST_ENTRY_YEAR = 1990


class Issue(BaseModel):
    level: Literal["problem", "warning"]
    kind: str
    text: str


class MatrixRow(BaseModel):
    id: uuid.UUID
    course_id: int
    course: str
    unit: str
    degree: str
    modality: str
    course_shift: str
    code: str
    matrix: str
    valid_from: str
    created_year: int
    active: bool
    shift: str | None
    total_workload: int | None
    required_workload: int | None
    required: int
    optional: int
    complementary: int
    in_selector: bool
    # Nenhuma matriz do curso segue ativa no SIGAA.
    course_retired: bool
    # Faixa de ingressos em que o app escolhe esta matriz pela data de entrada.
    automatic_from: str | None
    automatic_until: str | None
    level: Literal["ok", "warning", "problem"]
    issues: list[Issue]
    sigaa_url: str | None


class MatrixList(BaseModel):
    rows: list[MatrixRow]
    active_read_at: datetime | None
    inactive_read_at: datetime | None


class MatrixSubject(BaseModel):
    code: str
    name: str | None
    hours: int | None
    kind: str
    period: int | None


class MatrixDetail(BaseModel):
    subjects: list[MatrixSubject]


def _entries(until_year: int) -> list[str]:
    return [
        f"{year}.{half}"
        for year in range(FIRST_ENTRY_YEAR, until_year + 1)
        for half in (1, 2)
    ]


def automatic_ranges(
    curricula: list[Curriculum], shift: str | None, entries: list[str]
) -> dict[uuid.UUID, tuple[str, str]]:
    """Primeiro e último ingresso em que cada matriz é a automática (sem olhar a carga horária)."""
    found: dict[uuid.UUID, tuple[str, str]] = {}
    for entry in entries:
        if options := curriculum_options(curricula, entry, shift):
            chosen = max(options, key=preferred_revision).id
            found[chosen] = (found.get(chosen, (entry, entry))[0], entry)
    return found


def matrix_issues(
    curriculum: Curriculum,
    components: list[tuple[str, int | None, str]],
    hours: dict[str, int | None],
    in_selector: bool,
) -> list[Issue]:
    """`components` são (código, período, tipo) da matriz; `hours`, o cadastro das matérias."""
    issues: list[Issue] = []

    def add(level: str, kind: str, text: str) -> None:
        issues.append(Issue(level=level, kind=kind, text=text))

    required = [code for code, _, kind in components if kind == "required"]
    missing_required = [code for code in required if code not in hours]
    missing_other = [
        code for code, _, kind in components if kind != "required" and code not in hours
    ]
    if not required:
        add("problem", "empty", "Sem matérias obrigatórias: o fluxo sai vazio.")
    if missing_required:
        add(
            "problem",
            "required",
            f"{len(missing_required)} obrigatória(s) sem cadastro no SIGAA público "
            "(aparecem sem nome e sem horas).",
        )
    if missing_other:
        add(
            "warning",
            "optional",
            f"{len(missing_other)} optativa(s) ou complementar(es) sem cadastro.",
        )
    if not curriculum.total_workload:
        add(
            "problem",
            "workload",
            "Sem carga horária total: o app não reconhece esta matriz pela carga.",
        )
    if curriculum.required_workload and required and not missing_required:
        total = sum(hours[code] or 0 for code in required)
        if total != curriculum.required_workload:
            add(
                "warning",
                "mismatch",
                f"As obrigatórias somam {total}h, mas o SIGAA informa "
                f"{curriculum.required_workload}h: confira a estrutura.",
            )
    if not in_selector:
        add(
            "warning",
            "hidden",
            "Turno diferente do cadastro do curso: não aparece no seletor do fluxo.",
        )
    return issues


def _read_at(marker) -> datetime | None:
    try:
        return datetime.fromisoformat(marker.read_text(encoding="ascii"))
    except OSError, ValueError:
        return None


async def _list(session: AsyncSession) -> list[MatrixRow]:
    curricula = list(await session.scalars(select(Curriculum)))
    courses = {item.id: item for item in await session.scalars(select(Course))}
    components: dict[uuid.UUID, list[tuple[str, int | None, str]]] = defaultdict(list)
    for identifier, code, period, kind in await session.execute(
        select(
            CurriculumComponent.curriculum_id,
            CurriculumComponent.subject_code,
            CurriculumComponent.period,
            CurriculumComponent.kind,
        )
    ):
        components[identifier].append((code, period, kind))
    hours = dict(
        (await session.execute(select(Subject.code, Subject.hours))).tuples().all()
    )
    by_course: dict[int, list[Curriculum]] = defaultdict(list)
    for item in curricula:
        by_course[item.course_id].append(item)
    entries = _entries(datetime.now().year + 1)
    rows = []
    for course_id, items in by_course.items():
        course = courses[course_id]
        viewable = {item.id for item in by_shift(items, course.shift)}
        automatic = automatic_ranges(items, course.shift, entries)
        retired = not any(item.active for item in items)
        for item in items:
            own = components.get(item.id, [])
            issues = matrix_issues(item, own, hours, item.id in viewable)
            levels = {issue.level for issue in issues}
            first, last = automatic.get(item.id, (None, None))
            rows.append(
                MatrixRow(
                    id=item.id,
                    course_id=course_id,
                    course=course.name,
                    unit=course.unit.code,
                    degree=course.degree,
                    modality=course.modality,
                    course_shift=course.shift,
                    code=item.code,
                    matrix=item.matrix,
                    valid_from=item.valid_from,
                    created_year=item.created_year,
                    active=item.active,
                    shift=item.shift,
                    total_workload=item.total_workload,
                    required_workload=item.required_workload,
                    required=sum(kind == "required" for *_, kind in own),
                    optional=sum(kind == "optional" for *_, kind in own),
                    complementary=sum(kind == "complementary" for *_, kind in own),
                    in_selector=item.id in viewable,
                    course_retired=retired,
                    automatic_from=first,
                    # a faixa que chega ao último ingresso simulado segue em aberto
                    automatic_until=None if last == entries[-1] else last,
                    level="problem"
                    if "problem" in levels
                    else "warning"
                    if levels
                    else "ok",
                    issues=issues,
                    sigaa_url=SIGAA_CURRICULA.format(course.sigaa_id)
                    if course.sigaa_id
                    else None,
                )
            )
    # por curso e, dentro dele, da matriz mais nova para a mais antiga
    rows.sort(
        key=lambda row: (parse_semester(row.valid_from) or (0, 0), row.code),
        reverse=True,
    )
    rows.sort(key=lambda row: (row.course, row.unit, row.course_id))
    return rows


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> MatrixList:
    return MatrixList(
        rows=await db.read(_list),
        active_read_at=_read_at(sources.CURRICULA_MARKER),
        inactive_read_at=_read_at(sources.OLD_CURRICULA_MARKER),
    )


@router.get("/{curriculum_id}", dependencies=[auth.require_permission("operations")])
async def detail(curriculum_id: uuid.UUID, db: DatabaseDep) -> MatrixDetail:
    async def read(session: AsyncSession) -> MatrixDetail:
        if await session.get(Curriculum, curriculum_id) is None:
            raise HTTPException(404, "Matriz não encontrada.")
        rows = await session.execute(
            select(CurriculumComponent, Subject)
            .outerjoin(Subject, Subject.code == CurriculumComponent.subject_code)
            .where(CurriculumComponent.curriculum_id == curriculum_id)
        )
        subjects = [
            MatrixSubject(
                code=component.subject_code,
                name=subject.name if subject else None,
                hours=subject.hours if subject else None,
                kind=component.kind,
                period=component.period,
            )
            for component, subject in rows
        ]
        order = {"required": 0, "optional": 1, "complementary": 2}
        subjects.sort(
            key=lambda item: (order.get(item.kind, 3), item.period or 0, item.code)
        )
        return MatrixDetail(subjects=subjects)

    return await db.read(read)
