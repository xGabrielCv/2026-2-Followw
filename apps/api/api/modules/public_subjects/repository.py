from uuid import UUID

from sqlalchemy import ColumnElement, exists, func, literal_column, or_, select
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload, undefer

from api.db.models import Classroom, ClassroomProfessor, Professor, Subject
from api.db.search import all_terms, contains_term, lookup_sql
from api.equivalences import matches_curriculum_equivalence
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.public_subjects.sharing import shared_statistics


def _matches_query(
    q: str, semester: str | None, curriculum_id: UUID | None = None
) -> ColumnElement[bool]:
    source = aliased(Subject)

    def match(term: str) -> ColumnElement[bool]:
        conditions: list[ColumnElement[bool]] = [
            Subject.code.contains(term.upper(), autoescape=True),
            contains_term(Subject.name, term),
            # Equivalência direta nos dois sentidos: quem cita o termo e quem ele cita.
            Subject.equivalent_codes.has_key(term.upper()),
            Subject.code.in_(
                select(func.jsonb_array_elements_text(source.equivalent_codes)).where(
                    source.code == term.upper()
                )
            ),
        ]
        if curriculum_id is not None:
            conditions.extend(
                matches_curriculum_equivalence(term.upper(), curriculum_id)
            )
        if semester is not None:
            conditions.append(
                exists(
                    select(1)
                    .select_from(Classroom)
                    .join(ClassroomProfessor)
                    .join(Professor)
                    .where(
                        Classroom.subject_code == Subject.code,
                        Classroom.semester == semester,
                        Classroom.offer_active.is_(True),
                        contains_term(Professor.name, term),
                    )
                )
            )
        return or_(*conditions)

    return all_terms(q, match)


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
        self, codes: set[str], semester: str | None
    ) -> dict[str, list[tuple[str, str]]]:
        if not codes or semester is None:
            return {}
        prerequisite = func.jsonb_array_elements_text(
            func.jsonb_path_query_array(
                Subject.prerequisites, literal_column("'$[*][*]'")
            )
        ).column_valued("prerequisite")
        rows = await self._session.execute(
            select(prerequisite, Subject.code, Subject.name)
            .where(
                Subject.prerequisites.is_not(None),
                prerequisite.in_(codes),
                prerequisite != Subject.code,
                select(Classroom.id)
                .where(
                    Classroom.subject_code == Subject.code,
                    Classroom.semester == semester,
                    Classroom.offer_active.is_(True),
                )
                .exists(),
            )
            .distinct()
            .order_by(Subject.name, Subject.code)
        )
        result: dict[str, list[tuple[str, str]]] = {}
        for req, code, name in rows:
            result.setdefault(req, []).append((code, name))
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

    async def offered_subject_codes(
        self, codes: set[str], semester: str | None
    ) -> set[str]:
        if not codes:
            return set()
        semester = semester or await self.latest_semester()
        return set(
            await self._session.scalars(
                select(Classroom.subject_code)
                .where(
                    Classroom.subject_code.in_(codes),
                    Classroom.semester == semester,
                    Classroom.offer_active.is_(True),
                )
                .distinct()
            )
        )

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
    ) -> list[Subject]:
        """Cada componente com as turmas de `semester` (o regular ativo mais recente, se omitido)."""
        semester = semester or await self.latest_semester()
        query = select(Subject).order_by(Subject.code)
        if code is not None:
            query = query.where(Subject.code == code)
        if codes is not None:
            query = query.where(Subject.code.in_(codes))
        if unit_id is not None:
            query = query.where(Subject.unit_id == unit_id)
        if q is not None:
            query = query.where(_matches_query(q, semester, curriculum_id))
        offered = selectinload(
            Subject.classrooms.and_(
                Classroom.semester == semester, Classroom.offer_active.is_(True)
            )
        )
        return list(await self._session.scalars(query.options(offered)))
