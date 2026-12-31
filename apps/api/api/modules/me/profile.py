"""O perfil do aluno: vem do cookie cifrado do navegador (ou do SIGAA) e nunca vai para o banco."""

from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

import sigaa_client
from pydantic import BaseModel, ConfigDict
from sigaa_client import CurriculumWorkload, UserLevel
from sqlalchemy.ext.asyncio import AsyncSession

from api.account import AccountDep
from api.db.courses import course_ids
from api.db.main import DatabaseDep
from api.db.models import Course, Curriculum
from api.inline import inline
from api.modules.public_courses.repository import PublicCourseRepository
from api.modules.recommendations.ranking import CurriculumInfo, student_curriculum
from api.modules.recommendations.repository import RecommendationRepository
from api.schemas import CourseRef, UnitRef, course_ref, unit_ref


class Workload(CurriculumWorkload):
    mandatory: int | None = None
    optional: int | None = None
    complementary: int | None = None


class UserProfile(BaseModel):
    """O perfil como a API devolve: sem curso conhecido, curso e unidade são nulos."""

    model_config = ConfigDict(frozen=True)

    name: str
    registration: str
    photo: str | None
    email: str | None = None
    bio: str | None
    unit: UnitRef | None
    course: CourseRef | None
    entry_semester: str | None
    curriculum_subject_codes: list[str] | None = None
    integralization: int | None
    workload: Workload | None
    # Carga horária máxima por período da matriz do aluno, em horas.
    period_max_workload: int | None
    # Prazo da matriz, em semestres (catálogo público do SIGAA): padrão e máximo.
    min_semesters: int | None = None
    max_semesters: int | None = None
    # Teto de horas de módulo livre (eletivas) que contam para a integralização.
    elective_max_workload: int | None = None
    ira: float | None
    mp: float | None
    level: UserLevel


@dataclass(frozen=True)
class Enrollment:
    """Curso e matriz do aluno pelo catálogo público, a partir do perfil."""

    course: Course | None
    curriculum: Curriculum | None

    @property
    def course_id(self) -> int | None:
        return self.course.id if self.course else None

    @property
    def curriculum_id(self) -> UUID | None:
        return self.curriculum.id if self.curriculum else None


async def enrollment(
    session: AsyncSession,
    profile: sigaa_client.UserProfile,
    *,
    create_missing: bool = True,
) -> Enrollment:
    """A matriz pelo semestre de entrada, como o SIGAA não a informa."""
    pair = (profile.course, profile.unit)
    shift = profile.shift.value if profile.shift else None
    course_id = (
        await course_ids(
            session,
            [pair],
            shift,
            profile.degree,
            modality=profile.modality,
            create_missing=create_missing,
        )
    ).get(pair)
    if course_id is None:
        return Enrollment(None, None)
    course = await session.get_one(Course, course_id)
    curriculum = None
    if profile.entry_semester is not None:
        options = [
            CurriculumInfo.model_validate(c)
            for c in await PublicCourseRepository(session).list_curricula(course_id)
        ]
        selected = student_curriculum(
            options,
            profile.entry_semester,
            course.shift,
            profile.workload.total if profile.workload else None,
        )
        curriculum = await session.get(Curriculum, selected.id) if selected else None
    return Enrollment(course, curriculum)


class ProfileService:
    def __init__(self, account: AccountDep, db: DatabaseDep) -> None:
        self._account = account
        self._db = db

    async def get_profile(self) -> UserProfile:
        profile = await self._account.profile()
        result = await self._db.read(
            lambda session: _to_profile(session, profile, create_missing=False)
        )
        if result.course is None and profile.course and profile.unit:
            return await self._db.write(
                lambda session: _to_profile(session, profile, create_missing=True)
            )
        return result


async def _to_profile(
    session: AsyncSession,
    profile: sigaa_client.UserProfile,
    *,
    create_missing: bool = True,
) -> UserProfile:
    found = await enrollment(session, profile, create_missing=create_missing)
    codes = (
        sorted(await RecommendationRepository(session).components(found.curriculum.id))
        if found.curriculum
        else None
    )
    # Cargas por categoria só valem da matriz que fecha com o total do aluno: misturar matrizes
    # daria mínimos que não somam a carga total.
    matrix = found.curriculum
    if (
        matrix is not None
        and profile.workload is not None
        and matrix.total_workload != profile.workload.total
    ):
        matrix = None
    return UserProfile(
        name=profile.name,
        registration=profile.registration,
        photo=profile.photo,
        email=profile.email,
        bio=profile.bio,
        unit=unit_ref(found.course.unit) if found.course else None,
        course=course_ref(found.course),
        entry_semester=profile.entry_semester,
        curriculum_subject_codes=codes,
        integralization=profile.integralization,
        workload=Workload(
            **profile.workload.model_dump(),
            mandatory=matrix.required_workload if matrix else None,
            optional=matrix.optional_min_workload if matrix else None,
            complementary=matrix.complementary_min_workload if matrix else None,
        )
        if profile.workload
        else None,
        period_max_workload=found.curriculum.period_max_workload
        if found.curriculum
        else None,
        min_semesters=found.curriculum.min_semesters if found.curriculum else None,
        max_semesters=found.curriculum.max_semesters if found.curriculum else None,
        elective_max_workload=matrix.elective_max_workload if matrix else None,
        ira=profile.ira,
        mp=profile.mp,
        level=profile.level,
    )


ProfileServiceDep = Annotated[ProfileService, inline(ProfileService)]
