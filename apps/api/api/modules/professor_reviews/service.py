"""Avaliações anônimas de docentes: nota de 0 a 100, comentário e se cobram chamada.

Nada de quem avaliou é gravado. O navegador gera a credencial; o banco guarda só o verificador.
"""

import hashlib
import hmac
import json
from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.cookies import derive_key
from api.db.context import set_context
from api.db.main import DatabaseDep
from api.db.models import PendingSubmission, Professor, ProfessorReview, Subject
from api.inline import inline
from api.modules.community.review_queue import (
    Held,
    discard,
    hold,
    hold_hours,
    pending,
    read_settings,
)
from api.schemas import SubjectReference

Attendance = Literal["cobra", "nao_cobra", "varia"]
SubjectCode = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z0-9]{3,16}$"
    ),
]
# Comentários mais recentes no perfil; a média usa todas.
MAX_LISTED = 200


Retake = Literal["sim", "talvez", "nao"]
Modality = Literal["presencial", "remoto", "hibrido"]
# Listas fechadas: ninguém digita nada que possa identificar alguém.
AssessmentKind = Literal[
    "prova", "lista", "trabalho", "projeto", "seminario", "participacao", "quiz"
]
Tag = Literal[
    "aulas_dinamicas",
    "didatica_excelente",
    "explica_com_exemplos",
    "material_completo",
    "boa_com_duvidas",
    "respeita_os_alunos",
    "flexivel_com_prazos",
    "prova_justa",
    "prova_dificil",
    "cobra_muita_leitura",
    "muitos_trabalhos",
    "exige_presenca",
    "corrige_rapido",
    "atrasa_conteudo",
    "aula_cansativa",
]


class ReviewCriteria(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clarity: int | None = Field(default=None, ge=1, le=5)
    organization: int | None = Field(default=None, ge=1, le=5)
    assessment: int | None = Field(default=None, ge=1, le=5)
    availability: int | None = Field(default=None, ge=1, le=5)
    respect: int | None = Field(default=None, ge=1, le=5)
    punctuality: int | None = Field(default=None, ge=1, le=5)
    feedback: int | None = Field(default=None, ge=1, le=5)
    difficulty: int | None = Field(default=None, ge=1, le=5)
    workload: int | None = Field(default=None, ge=1, le=5)


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    semester: str | None = Field(default=None, pattern=r"^20[0-9]{2}\.[12]$")
    criteria: ReviewCriteria | None = None
    rating: int = Field(ge=0, le=100)
    comment: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None
    ) = None
    attendance: Attendance | None = None
    subject: SubjectCode | None = Field(
        default=None, description="Matéria em que o aluno teve aula com o docente."
    )
    would_retake: Retake | None = Field(
        default=None, description="Faria outra matéria com este docente."
    )
    modality: Modality | None = None
    assessment_types: list[AssessmentKind] = Field(default_factory=list, max_length=7)
    tags: list[Tag] = Field(default_factory=list, max_length=8)
    tips: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)] | None
    ) = Field(default=None, description="Dica para quem vai cursar.")
    assessment_notes: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=600)] | None
    ) = Field(default=None, description="Como o docente avalia, em texto livre.")


class NewReview(ReviewInput):
    siape: int = Field(gt=0, le=2**31 - 1)
    credential: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]


class Rating(BaseModel):
    count: int
    average: float = Field(description="Média das notas, de 0 a 100.")


class RatingSummary(Rating):
    attendance: dict[Attendance, int]


class Review(BaseModel):
    id: UUID
    rating: int
    semester: str | None
    criteria: ReviewCriteria | None
    comment: str | None
    attendance: Attendance | None
    subject: SubjectReference | None
    would_retake: Retake | None = None
    modality: Modality | None = None
    assessment_types: list[AssessmentKind] = Field(default_factory=list)
    tags: list[Tag] = Field(default_factory=list)
    tips: str | None = None
    assessment_notes: str | None = None
    # Só mês e ano: o dia ajudaria a descobrir quem avaliou.
    month: str


class CreatedReview(BaseModel):
    review: Review
    token: str = Field(description="Guarde no navegador para editar ou apagar depois.")


class Breakdown(BaseModel):
    """O que os alunos disseram em conjunto, sem ligar nada a uma avaliação só."""

    criteria: dict[str, float] = Field(description="Média de 1 a 5 de cada critério.")
    would_retake: dict[Retake, int]
    modality: dict[Modality, int]
    assessment_types: dict[AssessmentKind, int]
    tags: dict[Tag, int]


class ProfessorReviews(BaseModel):
    summary: RatingSummary | None
    breakdown: Breakdown | None = None
    reviews: list[Review]
    total: int
    page: int
    page_size: int


def _hash(token: str) -> str:
    # Tokens já emitidos pelo servidor têm 43 caracteres; seu verificador não muda.
    if len(token) == 43:
        return hashlib.sha256(token.encode()).hexdigest()
    return hmac.digest(derive_key("followw:review"), token.encode(), "sha256").hex()


def stored_fields(data: dict) -> dict:
    """As colunas de uma avaliação a partir do que o aluno enviou (também na aprovação)."""
    details = {
        key: value
        for key in ("would_retake", "modality", "assessment_types", "tags")
        if (value := data.get(key))
    }
    criteria = {
        key: value
        for key, value in (data.get("criteria") or {}).items()
        if value is not None
    }
    return {
        "semester": data.get("semester"),
        "criteria": criteria or None,
        "details": details or None,
        "tips": data.get("tips") or None,
        "assessment_notes": data.get("assessment_notes") or None,
        "subject_code": data.get("subject"),
        "rating": data["rating"],
        "comment": data.get("comment") or None,
        "attendance": data.get("attendance"),
    }


def _breakdown(rows: list[tuple[dict | None, dict | None]]) -> Breakdown | None:
    if not rows:
        return None
    sums: dict[str, list[int]] = {}
    counts: dict[str, dict[str, int]] = {
        key: {} for key in ("would_retake", "modality", "assessment_types", "tags")
    }
    for criteria, details in rows:
        for key, value in (criteria or {}).items():
            if isinstance(value, int):
                sums.setdefault(key, []).append(value)
        for key, bucket in counts.items():
            value = (details or {}).get(key)
            for item in value if isinstance(value, list) else [value]:
                if item:
                    bucket[item] = bucket.get(item, 0) + 1
    by_count = lambda bucket: dict(
        sorted(bucket.items(), key=lambda pair: (-pair[1], pair[0]))
    )
    return Breakdown.model_validate(
        {
            "criteria": {
                key: round(sum(values) / len(values), 1)
                for key, values in sums.items()
                if len(values) >= 1
            },
            "would_retake": counts["would_retake"],
            "modality": counts["modality"],
            "assessment_types": by_count(counts["assessment_types"]),
            "tags": dict(list(by_count(counts["tags"]).items())[:10]),
        }
    )


def _review(review: ProfessorReview, names: dict[str, str]) -> Review:
    code = review.subject_code
    details = review.details or {}
    return Review(
        would_retake=details.get("would_retake"),
        modality=details.get("modality"),
        assessment_types=details.get("assessment_types") or [],
        tags=details.get("tags") or [],
        tips=review.tips or None,
        assessment_notes=review.assessment_notes or None,
        id=review.id,
        rating=review.rating,
        semester=review.semester,
        criteria=ReviewCriteria.model_validate(
            {
                key: value
                for key, value in review.criteria.items()
                if key in ReviewCriteria.model_fields
            }
        )
        if review.criteria
        else None,
        comment=review.comment or None,
        attendance=review.attendance,
        subject=SubjectReference(code=code, name=names.get(code, code))
        if code
        else None,
        month=review.created_at.strftime("%Y-%m"),
    )


_ATTENDANCE: tuple[Attendance, ...] = ("cobra", "nao_cobra", "varia")


async def _rating_for_professor(
    session: AsyncSession, professor_id: UUID
) -> RatingSummary | None:
    row = (
        await session.execute(
            select(
                func.count(),
                func.round(func.avg(ProfessorReview.rating), 1),
                *(
                    func.count().filter(ProfessorReview.attendance == kind)
                    for kind in _ATTENDANCE
                ),
            ).where(ProfessorReview.professor_id == professor_id)
        )
    ).one()
    count, average, *attendance = row
    if not count:
        return None
    return RatingSummary(
        count=count,
        average=float(average),
        attendance=dict(zip(_ATTENDANCE, attendance, strict=True)),
    )


async def ratings_by_siape(
    session: AsyncSession, siapes: set[int]
) -> dict[int, RatingSummary]:
    if not siapes:
        return {}
    rows = await session.execute(
        select(
            Professor.siape,
            func.count(),
            func.round(func.avg(ProfessorReview.rating), 1),
            *(
                func.count().filter(ProfessorReview.attendance == kind)
                for kind in _ATTENDANCE
            ),
        )
        .join(Professor, Professor.id == ProfessorReview.professor_id)
        .where(Professor.siape.in_(siapes))
        .group_by(Professor.siape)
    )
    return {
        siape: RatingSummary(
            count=count,
            average=float(average),
            attendance=dict(zip(_ATTENDANCE, attendance, strict=True)),
        )
        for siape, count, average, *attendance in rows
    }


async def _names(session: AsyncSession, codes: set[str | None]) -> dict[str, str]:
    wanted = {code for code in codes if code}
    if not wanted:
        return {}
    rows = await session.execute(
        select(Subject.code, Subject.name).where(Subject.code.in_(wanted))
    )
    return dict(rows.all())


async def _professor_id(session: AsyncSession, siape: int) -> UUID:
    professor_id = await session.scalar(
        select(Professor.id).where(Professor.siape == siape)
    )
    if professor_id is None:
        raise HTTPException(404, "Docente não encontrado.")
    return professor_id


async def _own(session: AsyncSession, review_id: UUID, token: str) -> ProfessorReview:
    review = await session.get(ProfessorReview, review_id)
    # Sem o segredo certo, nem diz se a avaliação existe.
    if review is None or not hmac.compare_digest(review.token_hash, _hash(token)):
        raise HTTPException(404, "Avaliação não encontrada.")
    return review


async def _check_reference(
    session: AsyncSession,
    body: ReviewInput,
    saved: tuple[str | None, str | None] = (None, None),
) -> None:
    """Matéria do catálogo e semestre já iniciado; o que já estava gravado continua valendo."""
    subject, semester = saved
    if (
        body.subject
        and body.subject != subject
        and await session.get(Subject, body.subject) is None
    ):
        raise HTTPException(422, "Matéria não encontrada.")
    if (
        body.semester
        and body.semester != semester
        and body.semester > academic_calendar.current_regular_semester()
    ):
        raise HTTPException(422, "Escolha um semestre que já começou.")


def _content(body: ReviewInput) -> dict:
    return body.model_dump(
        include=set(ReviewInput.model_fields), exclude_none=False, mode="json"
    )


async def _queued(
    session: AsyncSession, review_id: UUID, token: str
) -> PendingSubmission | None:
    """A avaliação ainda em análise que este segredo controla."""
    row = await session.get(PendingSubmission, review_id)
    if (
        row is None
        or row.kind != "review"
        or not hmac.compare_digest(row.owner_key or "", _hash(token))
    ):
        return None
    return row


class ReviewService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db

    async def _check_duplicate(
        self,
        session: AsyncSession,
        professor_id: UUID,
        body: ReviewInput,
        excluding: UUID | None = None,
    ) -> None:
        if not body.comment or len(body.comment) < 20:
            return
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:scope))"),
            {"scope": f"reviews:{professor_id}"},
        )
        query = (
            select(ProfessorReview)
            .where(
                ProfessorReview.professor_id == professor_id,
                ProfessorReview.subject_code.is_not_distinct_from(body.subject),
                ProfessorReview.semester.is_not_distinct_from(body.semester),
            )
            .order_by(ProfessorReview.created_at.desc())
            .limit(2000)
        )
        if excluding:
            query = query.where(ProfessorReview.id != excluding)
        normalized = " ".join(body.comment.casefold().split())
        for item in await session.scalars(query):
            if item.comment and " ".join(item.comment.casefold().split()) == normalized:
                raise HTTPException(
                    409,
                    "Este comentário já foi publicado para este docente, matéria e semestre. Edite sua avaliação existente.",
                )

    async def create(self, body: NewReview) -> CreatedReview | Held:
        token = body.credential
        set_context(review_hash=_hash(token))

        async def write(session: AsyncSession) -> Review | Held:
            professor_id = await _professor_id(session, body.siape)
            await _check_reference(session, body)
            await self._check_duplicate(session, professor_id, body)
            hours = await hold_hours(
                session, "review", body.comment, body.tips, body.assessment_notes
            )
            if hours:
                queued = await pending(session, "review", str(professor_id))
                if body.comment and any(
                    data["comment"] == body.comment for _, data in queued
                ):
                    raise HTTPException(409, "Este comentário já está em análise.")
                return await hold(
                    session,
                    "review",
                    _content(body) | {"siape": body.siape},
                    hours=hours,
                    target_id=str(professor_id),
                    owner_key=_hash(token),
                )
            review = ProfessorReview(
                professor_id=professor_id,
                token_hash=_hash(token),
                **stored_fields(_content(body)),
            )
            session.add(review)
            await session.flush()
            await session.refresh(review)
            return _review(review, await _names(session, {body.subject}))

        result = await self._db.write(write)
        if isinstance(result, Held):
            return result
        return CreatedReview(review=result, token=token)

    async def update(
        self, review_id: UUID, token: str, body: ReviewInput
    ) -> Review | Held:
        set_context(review_hash=_hash(token))

        async def write(session: AsyncSession) -> Review | Held:
            waiting = await _queued(session, review_id, token)
            if waiting is not None:
                # Ainda em análise: valida duplicata, termos bloqueados e dados pessoais antes de atualizar.
                target_uuid = UUID(waiting.target_id)
                saved = json.loads(waiting.payload)
                await _check_reference(
                    session, body, (saved.get("subject"), saved.get("semester"))
                )
                if waiting.action == "edit":
                    orig = await session.get(ProfessorReview, target_uuid)
                    if orig is not None:
                        await self._check_duplicate(
                            session, orig.professor_id, body, target_uuid
                        )
                else:
                    await self._check_duplicate(session, target_uuid, body)
                hours = await hold_hours(
                    session, "review", body.comment, body.tips, body.assessment_notes
                )
                data = saved | _content(body)
                waiting.payload = json.dumps(data, ensure_ascii=False)
                settings = await read_settings(session)
                return Held(review_id, hours or settings.review_hours)
            review = await _own(session, review_id, token)
            await _check_reference(
                session, body, (review.subject_code, review.semester)
            )
            await self._check_duplicate(session, review.professor_id, body, review_id)
            hours = await hold_hours(
                session, "review", body.comment, body.tips, body.assessment_notes
            )
            # A edição de agora substitui a que ainda esperava aprovação: sem isso, aprovar a antiga
            # depois traria o texto velho de volta.
            for row, _ in await pending(session, "review", str(review_id)):
                await discard(session, row)
            if hours:
                return await hold(
                    session,
                    "review",
                    _content(body),
                    hours=hours,
                    action="edit",
                    target_id=str(review_id),
                    owner_key=_hash(token),
                )
            for key, value in stored_fields(_content(body)).items():
                setattr(review, key, value)
            await session.flush()
            return _review(review, await _names(session, {body.subject}))

        return await self._db.write(write)

    async def delete(self, review_id: UUID, token: str) -> None:
        set_context(review_hash=_hash(token))

        async def write(session: AsyncSession) -> None:
            waiting = await _queued(session, review_id, token)
            if waiting is not None:
                await discard(session, waiting)
                return
            await session.delete(await _own(session, review_id, token))
            for row, _ in await pending(session, "review", str(review_id)):
                await discard(session, row)
            from api.modules.community.activity import record_deletion

            await record_deletion(session, "reviews")

        await self._db.write(write)

    async def professor(
        self,
        siape: int,
        *,
        subject: str | None = None,
        semester: str | None = None,
        order: Literal["recent", "best", "worst"] = "recent",
        page: int = 1,
        page_size: int = 20,
    ) -> ProfessorReviews:
        async def load(session: AsyncSession) -> ProfessorReviews:
            professor_id = await _professor_id(session, siape)
            query = select(ProfessorReview).where(
                ProfessorReview.professor_id == professor_id
            )
            if subject:
                query = query.where(ProfessorReview.subject_code == subject.upper())
            if semester:
                query = query.where(ProfessorReview.semester == semester)
            total = await session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            sort = [ProfessorReview.created_at.desc(), ProfessorReview.id]
            if order != "recent":
                sort.insert(
                    0,
                    ProfessorReview.rating.desc()
                    if order == "best"
                    else ProfessorReview.rating.asc(),
                )
            reviews = list(
                await session.scalars(
                    query.order_by(*sort)
                    .offset((page - 1) * page_size)
                    .limit(page_size)
                )
            )
            names = await _names(session, {review.subject_code for review in reviews})
            summary = await _rating_for_professor(session, professor_id)
            everyone = await session.execute(
                select(ProfessorReview.criteria, ProfessorReview.details).where(
                    ProfessorReview.professor_id == professor_id
                )
            )
            return ProfessorReviews(
                summary=summary,
                breakdown=_breakdown([(c, d) for c, d in everyone]),
                reviews=[_review(review, names) for review in reviews[:MAX_LISTED]],
                total=total or 0,
                page=page,
                page_size=page_size,
            )

        return await self._db.read(load)

    async def ratings(self, siapes: set[int]) -> dict[int, RatingSummary]:
        return await self._db.read(lambda session: ratings_by_siape(session, siapes))


ReviewServiceDep = Annotated[ReviewService, inline(ReviewService)]
