from uuid import UUID

from sigaa_client import lookup_key
from sqlalchemy import ColumnElement, and_, func, or_, select, true
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload, undefer

from api.academic_calendar import parse_semester, unlock_semesters
from api.db.models import (
    PREREQUISITE_CODES,
    Classroom,
    ClassroomProfessor,
    Professor,
    Requirements,
    Subject,
)
from api.db.search import contains_term, in_list, lookup_sql
from api.equivalences import matches_curriculum_equivalence
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.public_subjects.matching import initials_pattern, numeral
from api.modules.public_subjects.sharing import shared_statistics
from api.schemas import RequirementOffers, SubjectReference, normalize

REGULAR_SEMESTERS = 4
# Acima disto, `?|` compara cada código com cada linha e perde para ler a tabela uma vez.
INDEXED_CODES = 30


def _matches_query(
    q: str,
    semester: str | None,
    curriculum_id: UUID | None = None,
    *,
    loose: bool = False,
) -> ColumnElement[bool]:
    """`loose` aceita o número em qualquer lugar do código: só vale quando a busca não acha nada."""
    source = aliased(Subject)

    def match(term: str) -> ColumnElement[bool]:
        conditions: list[ColumnElement[bool]] = [
            Subject.code.contains(term.upper(), autoescape=True),
            contains_term(Subject.name, term),
            # Equivalência direta nos dois sentidos: quem cita o termo e quem ele cita.
            Subject.equivalent_codes.has_key(term.upper()),
            in_list(
                Subject.code,
                select(func.jsonb_array_elements_text(source.equivalent_codes)).where(
                    source.code == term.upper()
                ),
            ),
        ]
        if curriculum_id is not None:
            conditions.extend(
                matches_curriculum_equivalence(term.upper(), curriculum_id)
            )
        if semester is not None:
            conditions.append(
                in_list(
                    Subject.code,
                    select(Classroom.subject_code)
                    .join(ClassroomProfessor)
                    .join(Professor)
                    .where(
                        Classroom.semester == semester,
                        Classroom.offer_active.is_(True),
                        contains_term(Professor.name, term),
                    )
                    .distinct(),
                )
            )
        return or_(*conditions)

    terms = lookup_key(q).split()
    if loose:
        return and_(*map(match, terms))
    words = [match(term) for term in terms if not numeral(term)]
    found = and_(true(), *words)
    if numbers := [number for term in terms if (number := numeral(term))]:
        # "cálculo 1" não é qualquer matéria com 1 no código, e "cálculo i" é a mesma. As palavras
        # vêm antes, pelo índice: o número sozinho leria o catálogo inteiro.
        named = (
            select(Subject.code, lookup_sql(Subject.name).label("name"))
            .where(found)
            .cte()
            .prefix_with("MATERIALIZED")
        )
        found = in_list(
            Subject.code,
            select(named.c.code).where(
                *(named.c.name.regexp_match(rf"\m({number})\M") for number in numbers)
            ),
        )
    if (initials := initials_pattern(q)) is not None:
        named = aliased(Subject)
        return or_(
            found,
            in_list(
                Subject.code,
                select(named.code).where(named.name.regexp_match(initials)),
            ),
        )
    return found


class SubjectCatalogRepository:
    """Componentes e turmas gravados pelo seed e pelo sync."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def classroom_professors(
        self, code: str, semester: str, number: str
    ) -> list[UUID] | None:
        classroom = await self._session.scalar(
            select(Classroom).where(
                Classroom.subject_code == code,
                Classroom.semester == semester,
                Classroom.number == number,
            )
        )
        if classroom is None:
            return None
        return [professor.id for professor in classroom.professors]

    async def historical_statistics(
        self, code: str, before: str
    ) -> list[tuple[str, list[UUID], list[dict[str, object]]]]:
        classrooms = await self._session.scalars(
            select(Classroom)
            .options(undefer(Classroom.statistics))
            .where(
                Classroom.subject_code == code,
                Classroom.semester < before,
                Classroom.statistics.is_not(None),
                Classroom.statistics != [],
                shared_statistics(),
            )
            .order_by(Classroom.semester.desc(), Classroom.number)
        )
        return [
            (
                classroom.semester,
                [professor.id for professor in classroom.professors],
                classroom.statistics or [],
            )
            for classroom in classrooms
        ]

    async def subject_names(self, codes: set[str]) -> dict[str, str]:
        if not codes:
            return {}
        return dict(
            (
                await self._session.execute(
                    select(Subject.code, Subject.name).where(Subject.code.in_(codes))
                )
            ).all()
        )

    async def subject_references(self, codes: set[str]) -> dict[str, SubjectReference]:
        if not codes:
            return {}
        rows = await self._session.execute(
            select(Subject.code, Subject.name, Subject.equivalences).where(
                Subject.code.in_(codes)
            )
        )
        refs = {}
        direct = {}
        for code, name, groups in rows:
            refs[code] = SubjectReference(code=code, name=name)
            direct[code] = {group[0] for group in groups or [] if len(group) == 1}
        for code, ref in refs.items():
            ref.same_name_equivalents = sorted(
                other
                for other in direct[code]
                if other != code
                and other in refs
                and refs[other].name == ref.name
                and code in direct[other]
            )
        return refs

    async def equivalences(self, codes: set[str]) -> dict[str, Requirements]:
        """Os grupos que valem por cada uma de `codes`, só das que têm algum."""
        if not codes:
            return {}
        rows = await self._session.execute(
            select(Subject.code, Subject.equivalences)
            .where(Subject.code.in_(codes), Subject.equivalences.is_not(None))
            .order_by(Subject.code)
        )
        return {code: groups for code, groups in rows if groups}

    async def reverse_equivalences(self, codes: set[str]) -> dict[str, list[str]]:
        """Quem cita sozinha uma de `codes` como equivalente: `X ≡ (A)` dá `A -> [X]`."""
        if not codes:
            return {}
        rows = await self._session.execute(
            select(Subject.code, Subject.equivalences)
            .where(Subject.equivalent_codes.has_any(array(sorted(codes))))
            .order_by(Subject.code)
        )
        result: dict[str, list[str]] = {}
        for code, equivalences in rows:
            for group in equivalences or []:
                if len(group) == 1 and group[0] in codes and group[0] != code:
                    result.setdefault(group[0], []).append(code)
        return result

    async def latest_semester(self) -> str | None:
        return await ClassroomRepository(self._session).offer_semester()

    async def unlocked_subjects(
        self, codes: set[str], semester: str | None = None
    ) -> dict[str, list[str]]:
        """Dependentes diretos com oferta na janela do calendário acadêmico."""
        if not codes:
            return {}
        prerequisite = func.jsonb_array_elements_text(PREREQUISITE_CODES).column_valued(
            "prerequisite"
        )
        semesters = unlock_semesters() or ([semester] if semester else [])
        rows = await self._session.execute(
            select(prerequisite, Subject.code, Subject.name)
            .where(
                PREREQUISITE_CODES.has_any(array(sorted(codes)))
                if len(codes) <= INDEXED_CODES
                else True,
                prerequisite.in_(codes),
                prerequisite != Subject.code,
                select(Classroom.id)
                .where(
                    Classroom.subject_code == Subject.code,
                    Classroom.semester.in_(semesters) if semesters else True,
                    Classroom.offer_active.is_(True),
                )
                .exists(),
            )
            .distinct()
            .order_by(Subject.name, Subject.code)
        )
        result: dict[str, list[str]] = {}
        for req, code, _ in rows:
            result.setdefault(req, []).append(code)
        return result

    async def offer_semesters(self, limit: int) -> list[str]:
        return list(
            await self._session.scalars(
                select(Classroom.semester)
                .where(Classroom.offer_active.is_(True))
                .distinct()
                .order_by(Classroom.semester.desc())
                .limit(limit)
            )
        )

    async def requirement_offers(
        self, codes: set[str], semester: str | None
    ) -> RequirementOffers:
        offers = RequirementOffers(recent=set(), semester=set())
        if not codes:
            return offers
        selected = semester or await self.latest_semester()
        parsed = parse_semester(selected) if selected else None
        selected_terms = (
            [selected, f"{parsed[0]}.2"]
            if selected and parsed and parsed[1] == 4
            else ([selected] if selected else [])
        )
        regular = (
            select(Classroom.semester)
            .where(
                Classroom.offer_active.is_(True),
                func.right(Classroom.semester, 2).in_((".1", ".2")),
            )
            .distinct()
            .order_by(Classroom.semester.desc())
            .limit(REGULAR_SEMESTERS)
        )
        is_recent = Classroom.semester.in_(regular)
        rows = await self._session.execute(
            select(Classroom.subject_code, Classroom.semester, is_recent)
            .where(
                Classroom.subject_code.in_(codes),
                Classroom.offer_active.is_(True),
            )
            .distinct()
        )
        for code, term, recent_offer in rows:
            if recent_offer:
                offers.recent.add(normalize(code))
            if term in selected_terms:
                offers.semester.add(normalize(code))
        return offers

    async def offer_page(self, semester: str, page: int, size: int) -> list[Subject]:
        active = (Classroom.semester == semester, Classroom.offer_active.is_(True))
        query = (
            select(Subject)
            .where(Subject.code.in_(select(Classroom.subject_code).where(*active)))
            .order_by(lookup_sql(Subject.name), Subject.code)
            .offset((page - 1) * size)
            .limit(size + 1)
            .options(selectinload(Subject.classrooms.and_(*active)))
        )
        return list(await self._session.scalars(query))

    async def list_subjects(
        self,
        *,
        q: str | None = None,
        code: str | None = None,
        codes: set[str] | None = None,
        unit_id: int | None = None,
        semester: str | None = None,
        curriculum_id: UUID | None = None,
        offered: bool = False,
        loose: bool = False,
    ) -> list[Subject]:
        """Cada componente com as turmas de `semester` (o regular ativo mais recente, se omitido).

        `offered` deixa só quem tem turma nesse semestre.
        """
        semester = semester or await self.latest_semester()
        query = select(Subject).order_by(Subject.code)
        if code is not None:
            query = query.where(Subject.code == code)
        if codes is not None:
            query = query.where(Subject.code.in_(codes))
        if unit_id is not None:
            query = query.where(Subject.unit_id == unit_id)
        if q is not None:
            query = query.where(_matches_query(q, semester, curriculum_id, loose=loose))
        active = (Classroom.semester == semester, Classroom.offer_active.is_(True))
        if offered:
            query = query.where(
                Subject.code.in_(select(Classroom.subject_code).where(*active))
            )
        classrooms = selectinload(Subject.classrooms.and_(*active))
        return list(await self._session.scalars(query.options(classrooms)))
