from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sigaa_client import UserProfile as SigaaProfile
from sqlalchemy.ext.asyncio import AsyncSession

from api.account import Account
from api.db.main import DatabaseDep
from api.db.models import Subject
from api.db.units import find_unit_id
from api.equivalences import load_curriculum_equivalences
from api.inline import inline
from api.modules.me.profile import enrollment
from api.modules.public_subjects.matching import by_closeness, has_numeral
from api.modules.public_subjects.repository import SubjectCatalogRepository
from api.modules.recommendations.ranking import (
    Component,
    ReasonCode,
    subject_kind,
)
from api.modules.recommendations.repository import RecommendationRepository
from api.modules.recommendations.service import (
    HistoryItem,
    Ranking,
    RecommendationService,
)
from api.schemas import (
    CatalogRequirements,
    ClassroomOffer,
    DisplayedRequirements,
    SubjectReference,
    UserSubject,
    displayed_requirements,
    named_requirements,
    normalize,
    requirement_codes,
    unit_ref,
)


class SubjectClassroom(ClassroomOffer):
    model_config = ConfigDict(frozen=True, from_attributes=True)

    sigaa_id: int | None = None
    number: str
    semester: str
    schedule: str | None = None
    room: str | None = None


class SubjectReason(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: ReasonCode
    # Quantidade medida nos critérios acumulativos: semestres, matérias ou horas.
    value: int | None = None


class SubjectRecommendation(BaseModel):
    """Motivos da posição no ranking, do mais ao menos relevante."""

    reasons: list[SubjectReason]
    # A matéria da matriz do aluno que esta cumpre por equivalência.
    replaces: SubjectReference | None = None


class CatalogSubject(UserSubject, DisplayedRequirements):
    """O componente com as turmas do semestre consultado e os requisitos."""

    # OU de Es: `[["A", "B"], ["C"]]` é `(A E B) OU C`; nulo quando desconhecido.
    prerequisites: CatalogRequirements | None = None
    corequisites: CatalogRequirements | None = None
    equivalences: CatalogRequirements | None = None
    specific_equivalences: CatalogRequirements | None = None
    classrooms: list[SubjectClassroom]
    # Tipo na matriz estimada de quem está logado; nulo sem login ou sem matriz.
    kind: Literal["mandatory", "optional", "free"] | None = None
    unlocks: list[SubjectReference] = Field(default_factory=list)
    curriculum_period: int | None = None
    recommendation: SubjectRecommendation | None = None


# O atual, o próximo e o anterior bastam para montar a grade.
class OfferPage(BaseModel):
    items: list[CatalogSubject]
    has_more: bool


PAGE_SIZE = 25
OFFER_SEMESTERS = 3


class PublicSubjectService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db

    async def offer_page(self, semester: str, page: int) -> OfferPage:
        async def read(session: AsyncSession) -> OfferPage:
            rows = await SubjectCatalogRepository(session).offer_page(
                semester, page, PAGE_SIZE
            )
            return OfferPage(
                items=await _catalog(session, None, rows[:PAGE_SIZE], semester),
                has_more=len(rows) > PAGE_SIZE,
            )

        return await self._db.read(read)

    async def offer_semesters(self) -> list[str]:
        return await self._db.read(
            lambda session: SubjectCatalogRepository(session).offer_semesters(
                OFFER_SEMESTERS
            )
        )

    async def search(
        self,
        q: str | None = None,
        *,
        code: str | None = None,
        unit: int | str | None = None,
        semester: str | None = None,
        account: Account | None = None,
        completed: frozenset[str] = frozenset(),
        history: tuple[HistoryItem, ...] = (),
        offered: bool = False,
    ) -> list[CatalogSubject]:
        if q is None and code is None and unit is None:
            if account is None:
                raise _invalid("Informe `q`, `code` ou `unit`.")
            ranking = await RecommendationService(account, self._db).recommend(
                completed, history, semester=semester
            )
            return await self._db.read(lambda session: _recommended(session, ranking))
        # O perfil vem do cookie do navegador: a matriz do aluno marca as matérias.
        profile = await account.profile() if account else None
        if profile is None:
            # Sem login não há escrita nenhuma: transação só de leitura.
            return await self._db.read(
                lambda session: _search(
                    session,
                    q,
                    code,
                    unit,
                    semester,
                    None,
                    create_missing=False,
                    offered=offered,
                )
            )
        result, needs_write = await self._db.read(
            lambda session: _search_with_status(
                session, q, code, unit, semester, profile, offered
            )
        )
        if needs_write:
            return await self._db.write(
                lambda session: _search(
                    session,
                    q,
                    code,
                    unit,
                    semester,
                    profile,
                    create_missing=True,
                    offered=offered,
                )
            )
        return result


async def _search_with_status(
    session: AsyncSession,
    q: str | None,
    code: str | None,
    unit: int | str | None,
    semester: str | None,
    profile: SigaaProfile,
    offered: bool,
) -> tuple[list[CatalogSubject], bool]:
    found = await enrollment(session, profile, create_missing=False)
    if found.course is None and profile.course and profile.unit:
        return [], True
    return await _search(
        session,
        q,
        code,
        unit,
        semester,
        profile,
        create_missing=False,
        resolved=found,
        offered=offered,
    ), False


async def _search(
    session: AsyncSession,
    q: str | None,
    code: str | None,
    unit: int | str | None,
    semester: str | None,
    profile: SigaaProfile | None,
    *,
    create_missing: bool = True,
    resolved=None,
    offered: bool = False,
) -> list[CatalogSubject]:
    repository = SubjectCatalogRepository(session)
    unit_id = await find_unit_id(session, unit)
    semester = semester or await repository.latest_semester()
    # A matriz vem antes da busca: ela pode ter equivalências só dela.
    curriculum = curriculum_id = None
    if profile is not None:
        found = resolved or await enrollment(
            session, profile, create_missing=create_missing
        )
        curriculum_id = found.curriculum_id
        if curriculum_id is not None:
            curriculum = await RecommendationRepository(session).components(
                curriculum_id
            )
    filters = {
        "q": q,
        "code": code,
        "unit_id": unit_id,
        "semester": semester,
        "curriculum_id": curriculum_id,
    }
    subjects: list[Subject] = []
    for loose in (False, True) if q and has_numeral(q) else (False,):
        subjects = await repository.list_subjects(
            **filters, offered=offered, loose=loose
        )
        if offered and not subjects:
            # A matéria existe, só não tem turma: quem buscou precisa saber disso, e não "nada encontrado".
            subjects = await repository.list_subjects(**filters, loose=loose)
        if subjects:
            break
    if q:
        subjects = by_closeness(q, subjects, curriculum)
    return await _catalog(session, curriculum, subjects, semester, curriculum_id)


async def _recommended(session: AsyncSession, ranking: Ranking) -> list[CatalogSubject]:
    if not ranking.items:
        return []
    repository = SubjectCatalogRepository(session)
    order = {item.code: index for index, item in enumerate(ranking.items)}
    semester = ranking.semester or await repository.latest_semester()
    subjects = await repository.list_subjects(codes=set(order), semester=semester)
    subjects.sort(key=lambda subject: order[normalize(subject.code)])
    names = await repository.subject_names(
        {item.replaces for item in ranking.items if item.replaces}
    )
    catalog = await _catalog(
        session, ranking.curriculum, subjects, semester, ranking.curriculum_id
    )
    result = []
    for subject in catalog:
        item = ranking.items[order[normalize(subject.code)]]
        reasons = [
            SubjectReason.model_validate(reason, from_attributes=True)
            for reason in item.reasons
        ]
        replaces = None
        update = {}
        if item.replaces:
            replaces = SubjectReference(
                code=item.replaces, name=names.get(item.replaces, item.replaces)
            )
            # Conta na matriz no lugar da original: mesmo tipo e período.
            component = ranking.curriculum[item.replaces]
            update = {
                "kind": subject_kind(ranking.curriculum, item.replaces),
                "curriculum_period": component.period or None,
            }
        update["recommendation"] = SubjectRecommendation(
            reasons=reasons, replaces=replaces
        )
        result.append(subject.model_copy(update=update))
    return result


async def _catalog(
    session: AsyncSession,
    curriculum: dict[str, Component] | None,
    subjects: list[Subject],
    semester: str | None = None,
    curriculum_id: UUID | None = None,
) -> list[CatalogSubject]:
    repository = SubjectCatalogRepository(session)
    unlocks = await repository.unlocked_subjects(
        {subject.code for subject in subjects}, semester
    )
    specific = await load_curriculum_equivalences(
        session, curriculum_id, {subject.code for subject in subjects}
    )
    codes = requirement_codes(subjects, specific.values())
    refs = await repository.subject_references(
        codes | {code for items in unlocks.values() for code in items}
    )
    offers = await repository.requirement_offers(codes, semester)
    # Código novo que vale por uma matéria da matriz conta como ela, não como módulo livre.
    stands = await _stand_ins(session, curriculum, curriculum_id)

    def position(code: str) -> str:
        return stands.get(normalize(code), code)

    return [
        CatalogSubject(
            code=subject.code,
            name=subject.name,
            hours=subject.hours,
            unit=unit_ref(subject.unit),
            prerequisites=named_requirements(subject.prerequisites, refs),
            corequisites=named_requirements(subject.corequisites, refs),
            equivalences=named_requirements(subject.equivalences, refs),
            specific_equivalences=named_requirements(
                (specific_groups := specific.get(normalize(subject.code))), refs
            ),
            **displayed_requirements(
                subject, refs, curriculum, offers, specific_equivalences=specific_groups
            ),
            classrooms=[
                SubjectClassroom.model_validate(classroom)
                for classroom in sorted(subject.classrooms, key=lambda c: c.number)
            ],
            unlocks=[
                refs[code] for code in unlocks.get(subject.code, []) if code in refs
            ],
            curriculum_period=component.period
            if curriculum is not None
            and (component := curriculum.get(normalize(position(subject.code))))
            is not None
            and component.period is not None
            and component.period > 0
            else None,
            kind=subject_kind(curriculum, position(subject.code))
            if curriculum is not None
            else None,
        )
        for subject in subjects
    ]


async def _stand_ins(
    session: AsyncSession,
    curriculum: dict[str, Component] | None,
    curriculum_id: UUID | None,
) -> dict[str, str]:
    """Para cada código fora da matriz, a matéria dela que ele cumpre sozinho."""
    if not curriculum:
        return {}
    catalog = await RecommendationRepository(session).catalog(
        set(curriculum), curriculum_id
    )
    found: dict[str, str] = {}
    for code in sorted(catalog, key=lambda c: (curriculum[c].kind != "required", c)):
        for group in catalog[code].equivalences or []:
            if len(group) == 1 and (other := normalize(group[0])) not in curriculum:
                found.setdefault(other, code)
    return found


def _invalid(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=detail
    )


PublicSubjectServiceDep = Annotated[PublicSubjectService, inline(PublicSubjectService)]
