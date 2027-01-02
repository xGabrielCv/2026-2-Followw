import re
import time
from collections.abc import Container, Iterable
from typing import Annotated, Literal, Protocol

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from api import cebraspe
from api.academic_calendar import parse_semester
from api.app_entry import read_entry
from api.db.main import DatabaseDep
from api.db.models import Course, Curriculum, Requirements, Subject
from api.db.units import find_unit_id
from api.equivalences import (
    load_curriculum_equivalences,
    specific_equivalence_end_semesters,
)
from api.flags import flags as read_flags
from api.inline import inline
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.public_courses.repository import PublicCourseRepository
from api.modules.public_subjects.repository import SubjectCatalogRepository
from api.schemas import (
    CatalogRequirements,
    DisplayedRequirements,
    RequirementOffers,
    SubjectReference,
    UnitRef,
    displayed_requirements,
    named_requirements,
    normalize,
    requirement_codes,
    unit_ref,
)
from api.tamburetei import (
    CourseIndicatorsCatalog,
    CourseIndicatorsDetail,
    course_indicator_summary,
    course_indicators,
    dashboard_summary,
    snapshot_updated_at,
)

_REVISION_RE = re.compile(r"/(-?\d+)$")
_SHIFTS = {"DIURNO": "D", "NOTURNO": "N"}

COURSES_PAGE_SIZE = 25


class PublicCourse(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: int
    sigaa_id: int | None
    name: str
    shift: str | None
    unit: UnitRef
    degree: str
    # O seed só traz cursos de graduação do SIGAA; os criados pelo sync não têm nível.
    level: Literal["Graduação"] | None


class CoursePage(BaseModel):
    items: list[PublicCourse]
    total: int
    page: int
    page_size: int


class CurriculumOption(BaseModel):
    model_config = ConfigDict(frozen=True, from_attributes=True)

    sigaa_id: int
    code: str
    valid_from: str
    matrix: str
    shift: Literal["D", "N"] | None
    active: bool = True


class CurriculumSubject(DisplayedRequirements):
    model_config = ConfigDict(frozen=True)

    code: str
    name: str | None = None
    hours: int | None = None
    unit: UnitRef | None = None
    prerequisites: CatalogRequirements | None = None
    corequisites: CatalogRequirements | None = None
    equivalences: CatalogRequirements | None = None
    specific_equivalences: CatalogRequirements | None = None
    specific_equivalences_end_semester: str | None = None
    # Sem turma com este código, as equivalentes que têm no semestre da oferta mais recente.
    offered_as: list[SubjectReference] = Field(default_factory=list)


class CurriculumPeriod(BaseModel):
    model_config = ConfigDict(frozen=True)

    period: int
    subjects: list[CurriculumSubject]


class CourseCurriculum(CurriculumOption):
    alternatives: list[CurriculumOption] = Field(default_factory=list)
    course_id: int
    degree: str
    modality: str
    entry_semester: str
    periods: list[CurriculumPeriod]
    complementary: list[CurriculumSubject]
    # Requisito de fora da matriz -> os grupos que valem por ele no cadastro.
    outside_equivalences: dict[str, Requirements] = Field(default_factory=dict)
    total_workload: int | None = None
    required_workload: int | None = None
    optional_min_workload: int | None = None
    complementary_min_workload: int | None = None
    elective_max_workload: int | None = None
    period_max_workload: int | None = None
    min_semesters: int | None = None
    max_semesters: int | None = None


class PasParametersCatalog(BaseModel):
    model_config = ConfigDict(frozen=True)

    updated_at: str | None = None
    pas_parameters: list[dict] = Field(default_factory=list)
    subprogramas_pas: list[dict] = Field(default_factory=list)


class PublicCourseService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db

    async def list_catalog(self) -> list[PublicCourse]:
        return await self._db.read(_list_catalog)

    async def list_courses(
        self,
        q: str | None,
        unit: int | str | None,
        page: int,
        page_size: int,
    ) -> CoursePage:
        return await self._db.read(
            lambda session: _list_courses(session, q, unit, page, page_size)
        )

    async def get_course(self, course_id: int) -> PublicCourse:
        return await self._db.read(lambda session: _get_course(session, course_id))

    async def get_pas_parameters(self) -> PasParametersCatalog:
        data = cebraspe.pas_parameters()
        return PasParametersCatalog(
            updated_at=data.get("updated_at"),
            pas_parameters=data.get("pas_parameters") or [],
            subprogramas_pas=data.get("subprogramas_pas") or [],
        )

    async def resolve_preliminary(self, requested: bool | None) -> bool:
        return await resolve_preliminary_policy(self._db, requested)

    async def get_indicators_catalog(
        self, *, include_preliminary: bool | None = None
    ) -> CourseIndicatorsCatalog:
        return await self._db.read(
            lambda session: _get_indicators_catalog(
                session, include_preliminary=include_preliminary
            )
        )

    async def get_course_indicators(
        self,
        course_id: int,
        degree: str | None = None,
        modality: str | None = None,
        *,
        include_preliminary: bool | None = None,
    ) -> CourseIndicatorsDetail:
        return await self._db.read(
            lambda session: _get_course_indicators(
                session,
                course_id,
                degree=degree,
                modality=modality,
                include_preliminary=include_preliminary,
            )
        )

    async def get_curriculum(
        self,
        course_id: int,
        entry_semester: str,
        curriculum_sigaa_id: int | None = None,
        total_workload: int | None = None,
        latest_active: bool = False,
    ) -> CourseCurriculum:
        return await self._db.read(
            lambda session: _load(
                session,
                course_id,
                entry_semester,
                curriculum_sigaa_id,
                total_workload,
                latest_active,
            )
        )


async def _list_catalog(session: AsyncSession) -> list[PublicCourse]:
    courses = await PublicCourseRepository(session).list_all_courses()
    return [_course(course) for course in courses]


async def _list_courses(
    session: AsyncSession,
    q: str | None,
    unit: int | str | None,
    page: int,
    page_size: int,
) -> CoursePage:
    unit_id = await find_unit_id(session, unit)
    courses, total = await PublicCourseRepository(session).list_courses(
        q, unit_id, page, page_size
    )
    return CoursePage(
        items=[_course(course) for course in courses],
        total=total,
        page=page,
        page_size=page_size,
    )


async def _get_course(session: AsyncSession, course_id: int) -> PublicCourse:
    course = await PublicCourseRepository(session).get_course(course_id)
    if course is None:
        raise HTTPException(404, "Curso não encontrado.")
    return _course(course)


_PRELIM_TTL_SECONDS = 15.0
_prelim_cache: tuple[float, bool, bool] | None = None


def invalidate_preliminary_policy() -> None:
    global _prelim_cache
    _prelim_cache = None


async def _load_preliminary_policy(session: AsyncSession) -> tuple[bool, bool]:
    resolved = await read_flags(session)
    enabled = bool(resolved.get("dpo_preliminar", True))
    default_include = (await read_entry(session)).dpo_preliminar_padrao == "incluir"
    return enabled, default_include


async def resolve_include_preliminary(
    session: AsyncSession, requested: bool | None
) -> bool:
    """Resolve exibição de dados preliminares do DPO respeitando política do Admin e escolha do app."""
    global _prelim_cache
    now = time.monotonic()
    if _prelim_cache is not None and _prelim_cache[0] > now:
        enabled, default_include = _prelim_cache[1], _prelim_cache[2]
    else:
        enabled, default_include = await _load_preliminary_policy(session)
        _prelim_cache = (now + _PRELIM_TTL_SECONDS, enabled, default_include)
    if not enabled:
        return False
    if requested is not None:
        return requested
    return default_include


async def resolve_preliminary_policy(db: DatabaseDep, requested: bool | None) -> bool:
    """Versão com cache curto que evita abrir sessão no banco em cache HIT."""
    now = time.monotonic()
    if _prelim_cache is not None and _prelim_cache[0] > now:
        enabled, default_include = _prelim_cache[1], _prelim_cache[2]
        if not enabled:
            return False
        return default_include if requested is None else requested
    return await db.read(
        lambda session: resolve_include_preliminary(session, requested)
    )


async def _get_indicators_catalog(
    session: AsyncSession, *, include_preliminary: bool | None = None
) -> CourseIndicatorsCatalog:
    prelim = (
        include_preliminary
        if include_preliminary is not None
        else await resolve_include_preliminary(session, None)
    )
    courses = await PublicCourseRepository(session).list_all_courses()
    summaries = {}
    for course in courses:
        summary = course_indicator_summary(
            course_id=course.id,
            name=course.name,
            shift=course.shift,
            unit_code=course.unit.code if course.unit else None,
            unit_name=course.unit.name if course.unit else None,
            degree=course.degree,
            modality=course.modality,
            include_preliminary=prelim,
        )
        if (
            summary.pas_latest is not None
            or summary.pas_average is not None
            or summary.vestibular_latest is not None
            or summary.latest_metrics is not None
        ):
            summaries[str(course.id)] = summary
    return CourseIndicatorsCatalog(
        updated_at=snapshot_updated_at(),
        dashboard=dashboard_summary(
            include_preliminary=prelim, followw_courses_count=len(courses)
        ),
        courses=summaries,
    )


async def _get_course_indicators(
    session: AsyncSession,
    course_id: int,
    *,
    degree: str | None = None,
    modality: str | None = None,
    include_preliminary: bool | None = None,
) -> CourseIndicatorsDetail:
    prelim = (
        include_preliminary
        if include_preliminary is not None
        else await resolve_include_preliminary(session, None)
    )
    course = await PublicCourseRepository(session).get_course(course_id)
    if course is None:
        raise HTTPException(404, "Curso não encontrado.")
    return course_indicators(
        course_id=course.id,
        name=course.name,
        shift=course.shift,
        unit_code=course.unit.code if course.unit else None,
        unit_name=course.unit.name if course.unit else None,
        degree=degree or course.degree,
        modality=modality or course.modality,
        include_preliminary=prelim,
    )


def _course(course: Course) -> PublicCourse:
    return PublicCourse(
        id=course.id,
        sigaa_id=course.sigaa_id,
        name=course.name,
        shift=course.shift,
        unit=UnitRef.model_validate(course.unit),
        degree=course.degree,
        level="Graduação" if course.sigaa_id is not None else None,
    )


async def _load(
    session: AsyncSession,
    course_id: int,
    entry_semester: str,
    curriculum_sigaa_id: int | None,
    total_workload: int | None = None,
    latest_active: bool = False,
) -> CourseCurriculum:
    repository = PublicCourseRepository(session)
    course = await repository.get_course(course_id)
    if course is None:
        raise HTTPException(404, "Curso não encontrado.")
    curricula = await repository.list_curricula(course_id)
    reference = entry_semester
    if latest_active and curriculum_sigaa_id is None:
        reference = latest_active_term(curricula, entry_semester, course.shift)
    options = curriculum_options(curricula, reference, course.shift)
    # Quem segue em outra matriz que não a do ingresso: a carga total dele diz qual é.
    if total_workload and all(c.total_workload != total_workload for c in options):
        same = [c for c in curricula if c.total_workload == total_workload]
        options = curriculum_options(same, entry_semester, course.shift) or options
    if not options:
        raise HTTPException(404, "Curso sem currículos cadastrados para este turno.")
    # Para consulta vale qualquer matriz do curso, inclusive as que não são a do ingresso.
    viewable = by_shift(curricula, course.shift)
    selected = _select(options, viewable, curriculum_sigaa_id)
    components = await repository.list_components(selected.id)
    catalog = SubjectCatalogRepository(session)
    matrix = {normalize(component.subject_code) for component, _ in components}
    reverse = await catalog.reverse_equivalences(matrix)
    specific = await load_curriculum_equivalences(
        session, selected.id, {component.subject_code for component, _ in components}
    )
    codes = requirement_codes(
        (subject for _, subject in components if subject), specific.values()
    )
    codes |= {code for items in reverse.values() for code in items}
    refs = await catalog.subject_references(codes)
    required = {
        normalize(code)
        for _, subject in components
        if subject
        for rules in (subject.prerequisites, subject.corequisites)
        for group in rules or []
        for code in group
    }
    outside = await catalog.equivalences(required - matrix)
    offers = await catalog.requirement_offers(codes, None)
    semester = await ClassroomRepository(session).offer_semester()
    current = (await catalog.requirement_offers(codes | matrix, semester)).semester
    periods: dict[int, list[CurriculumSubject]] = {0: []}
    complementary = []
    specific_end_map = specific_equivalence_end_semesters()
    for component, subject in components:
        end_sem = specific_end_map.get(
            (selected.sigaa_id, normalize(component.subject_code))
        )
        item = _subject(
            component.subject_code, subject, refs, matrix, offers, specific, end_sem
        )
        if extra := reverse.get(normalize(component.subject_code)):
            item = _with_reverse(item, extra, refs)
        item = _with_offered_as(item, current)
        if component.kind == "complementary":
            complementary.append(item)
        else:
            periods.setdefault(component.period, []).append(item)
    return CourseCurriculum(
        **CurriculumOption.model_validate(selected).model_dump(),
        alternatives=[
            CurriculumOption.model_validate(item)
            for item in sorted(
                viewable,
                key=lambda c: (parse_semester(c.valid_from) or (0, 0), revision(c)),
                reverse=True,
            )
            if item.sigaa_id != selected.sigaa_id
        ],
        course_id=course_id,
        degree=course.degree,
        modality=course.modality,
        entry_semester=entry_semester,
        periods=[
            CurriculumPeriod(period=period, subjects=items)
            for period, items in sorted(periods.items())
        ],
        complementary=complementary,
        outside_equivalences=outside,
        total_workload=selected.total_workload,
        required_workload=selected.required_workload,
        optional_min_workload=selected.optional_min_workload,
        complementary_min_workload=selected.complementary_min_workload,
        elective_max_workload=selected.elective_max_workload,
        period_max_workload=selected.period_max_workload,
        min_semesters=selected.min_semesters,
        max_semesters=selected.max_semesters,
    )


def latest_active_term[T: Versioned](
    curricula: Iterable[T], entry_semester: str, shift: str | None
) -> str:
    """No catálogo vale a matriz ativa mais recente do turno, mesmo de vigência futura."""
    terms = [
        (term, curriculum.valid_from)
        for curriculum in by_shift(curricula, shift)
        if curriculum.active and (term := parse_semester(curriculum.valid_from))
    ]
    entry = parse_semester(entry_semester)
    if not terms or (entry and max(terms)[0] <= entry):
        return entry_semester
    return max(terms)[1]


def _select(
    options: list[Curriculum], viewable: list[Curriculum], wanted: int | None
) -> Curriculum:
    if wanted is not None:
        for item in viewable:
            if item.sigaa_id == wanted:
                return item
        raise HTTPException(404, "Matriz não disponível para o curso.")
    return max(options, key=preferred_revision)


class Versioned(Protocol):
    sigaa_id: int
    code: str
    valid_from: str
    shift: str | None
    active: bool


def by_shift[T: Versioned](curricula: Iterable[T], shift: str | None) -> list[T]:
    """As matrizes do turno do curso e as sem turno definido (comum em matrizes históricas)."""
    curricula = list(curricula)
    shift = _SHIFTS.get(shift, shift) if shift else None
    if not shift:
        return curricula
    same = [c for c in curricula if c.shift == shift]
    neutral = [c for c in curricula if c.shift is None]
    if same:
        return [*same, *neutral] if neutral else same
    return neutral


def in_force[T: Versioned](curricula: Iterable[T], entry_semester: str) -> list[T]:
    """As matrizes da vigência mais recente até a entrada; se ela preceder todas, a mais antiga."""
    dated = [(term, c) for c in curricula if (term := parse_semester(c.valid_from))]
    if not dated:
        return []
    entry = parse_semester(entry_semester)
    previous = [term for term, _ in dated if entry is not None and term <= entry]
    valid_from = max(previous) if previous else min(term for term, _ in dated)
    return [c for term, c in dated if term == valid_from]


def curriculum_options[T: Versioned](
    curricula: list[T], entry_semester: str, shift: str | None
) -> list[T]:
    same_shift = by_shift(curricula, shift)
    entry = parse_semester(entry_semester)
    active = in_force([c for c in same_shift if c.active], entry_semester)
    if (
        active
        and (active_term := parse_semester(active[0].valid_from))
        and (entry is None or active_term <= entry)
    ):
        return active
    return in_force(same_shift, entry_semester)


def preferred_revision(item: Versioned) -> tuple[bool, int, int]:
    return (item.active, *revision(item))


def revision(item: Versioned) -> tuple[int, int]:
    # O sufixo do código é a revisão da matriz (ex.: 2680/4).
    match = _REVISION_RE.search(item.code)
    return (int(match[1]) if match else 0, item.sigaa_id)


def _subject(
    code: str,
    subject: Subject | None,
    refs: dict[str, SubjectReference],
    matrix: Container[str],
    offers: RequirementOffers,
    specific: dict[str, Requirements],
    specific_end_semester: str | None = None,
) -> CurriculumSubject:
    if subject is None:
        return CurriculumSubject(code=code)
    specific_groups = specific.get(normalize(subject.code))
    return CurriculumSubject(
        code=code,
        name=subject.name,
        hours=subject.hours,
        unit=unit_ref(subject.unit),
        prerequisites=named_requirements(subject.prerequisites, refs),
        corequisites=named_requirements(subject.corequisites, refs),
        equivalences=named_requirements(subject.equivalences, refs),
        specific_equivalences=named_requirements(specific_groups, refs),
        specific_equivalences_end_semester=specific_end_semester
        if specific_groups
        else None,
        **displayed_requirements(
            subject, refs, matrix, offers, specific_equivalences=specific_groups
        ),
    )


def _with_reverse(
    item: CurriculumSubject, codes: list[str], refs: dict[str, SubjectReference]
) -> CurriculumSubject:
    """Códigos renovados (ex.: FGA0161 cita FGA0302) valem nos dois sentidos."""
    groups = item.equivalences or []
    known = {group[0].code for group in groups if len(group) == 1}
    extra = named_requirements([[code] for code in codes if code not in known], refs)
    if not extra:
        return item
    return item.model_copy(update={"equivalences": [*groups, *extra]})


def _with_offered_as(item: CurriculumSubject, current: set[str]) -> CurriculumSubject:
    if normalize(item.code) in current:
        return item
    found = {
        other.code: other.subject
        for group in (*(item.equivalences or []), *(item.specific_equivalences or []))
        if len(group) == 1
        for other in group
        if other.subject and normalize(other.code) in current
    }
    return (
        item.model_copy(update={"offered_as": list(found.values())}) if found else item
    )


PublicCourseServiceDep = Annotated[PublicCourseService, inline(PublicCourseService)]
