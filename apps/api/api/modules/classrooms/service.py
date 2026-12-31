"""As turmas do aluno, lidas do SIGAA a cada pedido.

Do que vem, o banco guarda só a turma pública (horário, sala, docentes, aulas previstas e
índices); quem está nela e com qual menção fica só na resposta, e o navegador a guarda.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

import httpx
import sigaa_client
from pydantic import BaseModel, ConfigDict
from sigaa_client import (
    ClassroomNotFound,
    ClassroomTeachingPlan,
    Grade,
    GradesUnavailable,
    SigaaError,
    SigaaParseError,
    StatisticsShare,
    Transcript,
    TranscriptStatus,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.account import AccountDep
from api.db.courses import course_ids
from api.db.enums import ClassroomStatus
from api.db.main import DatabaseDep
from api.db.models import Classroom, Course
from api.inline import inline
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.me.profile import enrollment
from api.modules.public_subjects.sharing import has_enrolled
from api.modules.recommendations.repository import RecommendationRepository
from api.schemas import (
    ClassroomOffer,
    CourseRef,
    ProfessorRef,
    UnitRef,
    UserSubject,
    course_ref,
    normalize,
    professor_refs,
    unit_ref,
)

GRADED_TRANSCRIPT_STATUSES = frozenset(
    (
        TranscriptStatus.APR,
        TranscriptStatus.REP,
        TranscriptStatus.REPF,
        TranscriptStatus.REPMF,
    )
)


def _resolve_grade_conflicts(
    transcript: Transcript,
    conflicts: dict[tuple[str, str], frozenset[Grade | None]],
) -> dict[tuple[str, str, str], Grade]:
    """Confirma uma única menção do relatório por código, semestre e turma, sem persistir nada."""
    candidates: dict[tuple[str, str, str], set[Grade]] = {}
    for item in transcript.components:
        if (
            item.status not in GRADED_TRANSCRIPT_STATUSES
            or not item.semester
            or not item.classroom_number
            or item.grade is None
        ):
            continue
        pair = (normalize(item.code), item.semester)
        if pair not in conflicts:
            continue
        candidates.setdefault((*pair, item.classroom_number), set()).add(item.grade)
    return {
        key: next(iter(found))
        for key, found in candidates.items()
        if len(found) == 1 and next(iter(found)) in conflicts[key[:2]]
    }


class ClassroomMember(BaseModel):
    model_config = ConfigDict(frozen=True)

    name: str
    registration: str
    photo: str | None = None
    email: str | None = None
    course: CourseRef | None = None
    unit: UnitRef | None = None


class ClassroomMembers(BaseModel):
    model_config = ConfigDict(frozen=True)

    students: list[ClassroomMember]
    monitors: list[ClassroomMember]
    professors: list[ProfessorRef]


class ParticipantSubject(UserSubject):
    kind: Literal["mandatory", "optional", "complementary", "free"] | None = None


class ParticipantClassroom(sigaa_client.Classroom, ClassroomOffer):
    """A turma com a menção do usuário, `None` enquanto não lançada."""

    subject: ParticipantSubject
    grade: Grade | None = None
    # A menção que o relatório do SIGAA já traz, mesmo com a turma ainda listada como atual
    # (depois do fim das aulas o SIGAA demora a encerrá-la). `grade` segue só nas encerradas.
    reported_grade: Grade | None = None
    status: ClassroomStatus | None = None


@dataclass(frozen=True)
class Turma:
    """Uma turma do aluno: o SIGAA a abre pelo `front_end_id`; `row` é a turma pública."""

    front_end_id: str
    row: Classroom
    current: bool


class ClassroomService:
    def __init__(self, account: AccountDep, db: DatabaseDep) -> None:
        self._account = account
        self._db = db

    @property
    def account(self):
        return self._account

    async def list_classrooms(
        self, semester: str | None = None
    ) -> list[ParticipantClassroom]:
        turmas = await self.list_turmas(semester)
        cal = await self._db.read(academic_calendar.read_calendar)
        # A menção só existe nas encerradas (ou em turma atual cujo semestre já acabou pelo
        # calendário): sem elas, nem vai ao relatório de notas.
        has_gradable = any(
            not turma.current
            or academic_calendar.ended(
                turma.row.semester,
                academic_calendar.Event.SEMESTER_END,
                calendar=cal,
            )
            for turma in turmas
        )
        grades: dict[tuple[str, str], Grade | None] = {}
        resolved_grades: dict[tuple[str, str, str], Grade] = {}
        if has_gradable:
            try:
                raw_grades = await self._account.grades()
            except GradesUnavailable:
                # Nas turmas atuais a menção é acessória. No histórico não: a lista sem ela
                # trocaria, no aparelho, as menções já salvas por vazio.
                if semester is not None:
                    raise
                raw_grades = []
            conflicts: dict[tuple[str, str], frozenset[Grade | None]] = {}
            for item in raw_grades:
                key = (normalize(item.subject_code), item.semester)
                if item.conflicting_grades:
                    conflicts[key] = item.conflicting_grades
                else:
                    grades[key] = item.grade
            turma_keys = {
                (normalize(turma.row.subject_code), turma.row.semester)
                for turma in turmas
            }
            needed_conflicts = {k: v for k, v in conflicts.items() if k in turma_keys}
            if needed_conflicts:
                try:
                    client = await self._account.client()
                    transcript = await client.documents.get_transcript(
                        await self._account.enrollment()
                    )
                    resolved_grades = _resolve_grade_conflicts(
                        transcript, needed_conflicts
                    )
                except SigaaError, httpx.HTTPError:
                    # Falha no histórico não derruba a lista; menção conflitante fica vazia.
                    resolved_grades = {}
        profile = await self._account.profile()

        async def kinds(session: AsyncSession):
            found = await enrollment(session, profile, create_missing=False)
            if not found.curriculum_id:
                return None
            components = await RecommendationRepository(session).components(
                found.curriculum_id
            )
            if not components:
                return None
            return {
                code: "mandatory" if item.kind == "required" else item.kind
                for code, item in components.items()
            }

        curriculum = await self._db.read(kinds)
        return [
            to_classroom(turma, grades, curriculum, cal, resolved_grades)
            for turma in turmas
        ]

    async def list_turmas(self, semester: str | None = None) -> list[Turma]:
        """As turmas da lista do aluno, na ordem em que ela é exibida."""
        items = await self._account.classrooms()
        rows = await self._db.write(
            lambda session: ClassroomRepository(session).save_public(
                items, datetime.now(UTC)
            )
        )
        turmas = [
            Turma(item.id, rows[item.id], item.current)
            for item in items
            if item.id in rows and _in_semester(item, semester)
        ]
        turmas.sort(key=lambda turma: (turma.row.subject.name, turma.row.number))
        return sorted(turmas, key=lambda turma: turma.row.semester, reverse=True)

    async def get_turma(self, classroom_id: str) -> Turma:
        """A turma pelo `frontEndIdTurma` ou pelo `sigaa_id`, se for do aluno."""
        # O catálogo compartilhado nunca comprova vínculo com o aluno desta requisição.
        for turma in await self.list_turmas("all"):
            if classroom_id in (turma.front_end_id, str(turma.row.sigaa_id)):
                return turma
        raise ClassroomNotFound(f"Turma `{classroom_id}` não é do usuário.")

    async def list_members(self, classroom_id: str) -> ClassroomMembers:
        turma = await self.get_turma(classroom_id)
        client = await self._account.client()
        members = await _read_members(client, turma.front_end_id)
        return await self._db.write(
            lambda session: _members(session, turma.row.id, members)
        )

    async def get_statistics(self, classroom_id: str) -> list[StatisticsShare]:
        turma = await self.get_turma(classroom_id)
        return (await self._statistics_of([turma]))[0].shares

    async def get_turmas(self, classroom_ids: list[str]) -> list[Turma]:
        """As turmas do aluno entre as pedidas, com uma só leitura da lista do SIGAA.

        Quem não é do aluno fica de fora: a lista lida agora é a prova do vínculo.
        """
        wanted = set(classroom_ids)
        return [
            turma
            for turma in await self.list_turmas("all")
            if turma.front_end_id in wanted or str(turma.row.sigaa_id) in wanted
        ]

    async def get_statistics_batch(
        self, classroom_ids: list[str]
    ) -> list[ClassroomStatisticsResult]:
        """Os índices de várias turmas do aluno com uma só leitura da lista do SIGAA.

        A turma cuja leitura falha fica de fora, e quem pediu repete só ela.
        """
        return await self._statistics_of(
            await self.get_turmas(classroom_ids), skip_failed=True
        )

    async def list_members_batch(
        self, classroom_ids: list[str]
    ) -> list[ClassroomMembersResult]:
        """Participantes de várias turmas do aluno; só a resposta os leva, nada além dos docentes é gravado.

        Em sequência, pois as turmas dividem a sessão. A turma cuja leitura falha fica de fora,
        e quem pediu repete só ela.
        """
        results: list[ClassroomMembersResult] = []
        for turma in await self.get_turmas(classroom_ids):
            try:
                client = await self._account.client()
                members = await _read_members(client, turma.front_end_id)
            except SigaaError, httpx.HTTPError, TimeoutError:
                continue
            view = await self._db.write(
                lambda session, turma=turma, members=members: _members(
                    session, turma.row.id, members
                )
            )
            results.append(
                ClassroomMembersResult(classroom_id=turma.front_end_id, members=view)
            )
        return results

    async def _statistics_of(
        self, turmas: list[Turma], *, skip_failed: bool = False
    ) -> list[ClassroomStatisticsResult]:
        """Do banco quando o índice público da turma já está fechado; senão, do SIGAA.

        O índice da turma encerrada é público e anônimo (percentuais, sem ninguém): o que um aluno
        da turma já trouxe serve aos outros, e só o que falta é buscado no SIGAA, em sequência
        porque as turmas dividem a sessão. Só o aluno da turma chega aqui: a lista é a dele.
        """
        calendar = await self._db.read(academic_calendar.read_calendar)
        saved = await self._db.read(
            lambda session: saved_statistics(
                session, [turma.row.id for turma in turmas if not turma.current]
            )
        )
        results: list[ClassroomStatisticsResult] = []
        for turma in turmas:
            if turma.current:
                results.append(
                    ClassroomStatisticsResult(
                        classroom_id=turma.front_end_id, shares=[]
                    )
                )
                continue
            stored = _stored_statistics(turma, saved.get(turma.row.id), calendar)
            if stored is not None:
                results.append(
                    ClassroomStatisticsResult(
                        classroom_id=turma.front_end_id,
                        shares=stored,
                        source="servidor",
                    )
                )
                continue
            try:
                client = await self._account.client()
                shares = await client.classrooms.get_classroom_statistics(
                    turma.front_end_id
                )
            except SigaaError, httpx.HTTPError, TimeoutError:
                if skip_failed:
                    continue
                raise
            await self._db.write(
                lambda session, turma=turma, shares=shares: ClassroomRepository(
                    session
                ).save_statistics(turma.row.id, shares, datetime.now(UTC))
            )
            results.append(
                ClassroomStatisticsResult(
                    classroom_id=turma.front_end_id, shares=list(shares), source="sigaa"
                )
            )
        return results

    async def get_teaching_plan(
        self, classroom_id: str
    ) -> ClassroomTeachingPlan | None:
        turma = await self.get_turma(classroom_id)
        client = await self._account.client()
        return await client.classrooms.get_classroom_teaching_plan(turma.front_end_id)


class ClassroomMembersResult(BaseModel):
    classroom_id: str
    members: ClassroomMembers


class ClassroomStatisticsResult(BaseModel):
    """Os índices de uma turma encerrada e de onde vieram: do banco ou lidos agora no SIGAA."""

    classroom_id: str
    shares: list[StatisticsShare]
    source: Literal["servidor", "sigaa"] | None = None


async def saved_statistics(
    session: AsyncSession, classroom_ids: list[UUID]
) -> dict[UUID, tuple[list[dict[str, object]] | None, datetime | None]]:
    """Os índices guardados das turmas, numa leitura só (as colunas são adiadas no modelo)."""
    if not classroom_ids:
        return {}
    rows = await session.execute(
        select(
            Classroom.id, Classroom.statistics, Classroom.statistics_synced_at
        ).where(Classroom.id.in_(classroom_ids))
    )
    return {row.id: (row.statistics, row.statistics_synced_at) for row in rows}


def _stored_statistics(
    turma: Turma,
    saved: tuple[list[dict[str, object]] | None, datetime | None] | None,
    calendar: academic_calendar.AcademicCalendar | None,
) -> list[StatisticsShare] | None:
    """Índice já guardado e lido depois da consolidação das menções; vazio nunca vale."""
    if saved is None:
        return None
    statistics, synced_at = saved
    if not statistics or synced_at is None:
        return None
    if not academic_calendar.grades_frozen(turma.row.semester, synced_at, calendar):
        return None
    if statistics_outdated(saved, turma.row.semester, calendar):
        return None
    try:
        return [StatisticsShare.model_validate(item) for item in statistics]
    except ValueError:
        return None


def statistics_outdated(
    saved: tuple[list[dict[str, object]] | None, datetime | None] | None,
    semester: str,
    calendar: academic_calendar.AcademicCalendar | None,
) -> bool:
    """Falta ler o índice, ou o guardado é parcial (docente que consolida com atraso)."""
    if saved is None or saved[1] is None:
        return True
    statistics, synced_at = saved
    return has_enrolled(
        statistics or ()
    ) and not academic_calendar.partial_statistics_settled(
        semester, synced_at, calendar
    )


def _in_semester(item: sigaa_client.Classroom, semester: str | None) -> bool:
    if semester is None:
        return item.current
    return semester == "all" or item.semester == semester


def to_classroom(
    turma: Turma,
    grades: dict[tuple[str, str], Grade | None] | None = None,
    curriculum: dict[str, str] | None = None,
    calendar: academic_calendar.AcademicCalendar | None = None,
    resolved_grades: dict[tuple[str, str, str], Grade] | None = None,
) -> ParticipantClassroom:
    classroom = turma.row
    subject = classroom.subject
    pair = (normalize(classroom.subject_code), classroom.semester)
    grade = (grades or {}).get(pair)
    if pair not in (grades or {}) and resolved_grades:
        grade = resolved_grades.get((*pair, classroom.number))
    return ParticipantClassroom(
        id=turma.front_end_id,
        sigaa_id=classroom.sigaa_id,
        number=classroom.number,
        semester=classroom.semester,
        schedule=classroom.schedule,
        room=classroom.room,
        current=turma.current,
        subject=ParticipantSubject(
            code=subject.code,
            name=subject.name,
            hours=subject.hours,
            unit=unit_ref(subject.unit),
            kind=curriculum.get(subject.code.strip().upper(), "free")
            if curriculum is not None
            else None,
        ),
        grade=None if turma.current else grade,
        reported_grade=grade,
        status=(
            ClassroomStatus.CURSANDO
            if turma.current
            else academic_calendar.member_status(classroom.semester, calendar=calendar)
        ),
        professors=professor_refs(classroom.professors),
        vacancies=classroom.vacancies,
        occupied=classroom.occupied,
    )


async def _read_members(
    client: sigaa_client.SigaaClient, classroom_id: str
) -> list[sigaa_client.ClassroomMember]:
    """Os participantes; só na segunda leitura seguida sem a seção de docentes ela é aceita sem eles.

    Os docentes já guardados continuam valendo: sem nenhum na lista, o banco devolve os que tem.
    """
    try:
        return await client.classrooms.list_classroom_members(classroom_id)
    except SigaaParseError:
        return await client.classrooms.list_classroom_members(
            classroom_id, allow_missing_faculty=True
        )


async def _members(
    session: AsyncSession,
    classroom_id: object,
    members: list[sigaa_client.ClassroomMember],
) -> ClassroomMembers:
    """Os docentes (públicos) vão para o banco; alunos e monitores, só para a resposta."""
    repository = ClassroomRepository(session)
    professors = await repository.save_professor_members(classroom_id, members)
    people = [
        m
        for m in members
        if m.role != sigaa_client.ClassroomRole.PROFESSOR and m.registration
    ]
    ids = await course_ids(session, {(m.course, m.unit) for m in people})
    courses = {
        course.id: course for course in await repository.courses(set(ids.values()))
    }

    def member(m: sigaa_client.ClassroomMember) -> ClassroomMember:
        assert m.registration is not None
        course: Course | None = courses.get(ids.get((m.course or "", m.unit or ""), -1))
        return ClassroomMember(
            name=m.name,
            registration=m.registration,
            photo=m.photo,
            email=m.email,
            course=course_ref(course),
            unit=unit_ref(course.unit) if course else None,
        )

    def of(role: sigaa_client.ClassroomRole) -> list[ClassroomMember]:
        chosen = [member(m) for m in people if m.role == role]
        return sorted(chosen, key=lambda m: m.name)

    return ClassroomMembers(
        students=of(sigaa_client.ClassroomRole.ALUNO),
        monitors=of(sigaa_client.ClassroomRole.MONITOR),
        professors=list(professor_refs(professors)),
    )


ClassroomServiceDep = Annotated[ClassroomService, inline(ClassroomService)]
