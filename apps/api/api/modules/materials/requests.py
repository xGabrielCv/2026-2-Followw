"""Pedidos de material por matéria: escolhas de uma lista e sem autor.

O único texto livre é o de "outra atividade", barrado se tiver dado pessoal, link ou contato.

O pedido é atendido quando alguém envia um material apontando para ele; o material entra na matéria
como qualquer outro e o pedido passa a apontar para ele.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, StringConstraints, model_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.anonymous import owns, resource_key
from api.db.main import DatabaseDep
from api.db.models import (
    Classroom,
    ClassroomProfessor,
    MaterialRequest,
    Professor,
    Subject,
)
from api.db.search import contains_term
from api.modules.community.review_queue import (
    _fold,
    read_settings,
    reject_personal_data,
)
from api.modules.community.spam import SpamRejected, analyze, repeated
from api.schemas import SubjectReference

RequestKind = Literal[
    "prova1",
    "prova2",
    "prova3",
    "final",
    "lista",
    "gabarito",
    "resumo",
    "slides",
    "anotacao",
    "trabalho",
    "plano",
    "outro",
]
Resolved = Literal["qualquer", "resolvido", "em_branco"]
Need = Literal["sem_pressa", "semana", "prova"]
_LINK = re.compile(r"https?:|www\.|@|\.com\b|\bwhats|\btelegram", re.IGNORECASE)

MAX_OPEN_PER_SUBJECT = 30
MAX_OPEN_PER_AUTHOR = 5
OPEN_DAYS = 180
FULFILLED_DAYS = 60


class RequestInput(BaseModel):
    kind: RequestKind
    semester: str | None = None
    professor: str | None = None
    resolved: Resolved = "qualquer"
    need: Need = "sem_pressa"
    detail: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=3, max_length=60)
        ]
        | None
    ) = None

    @model_validator(mode="after")
    def _detail_only_for_other(self) -> RequestInput:
        if self.kind == "outro" and not self.detail:
            raise ValueError("Descreva o que você procura.")
        if self.kind != "outro" and self.detail:
            raise ValueError("O texto só vale para outra atividade.")
        return self


class RequestItem(BaseModel):
    id: uuid.UUID
    subject: SubjectReference
    kind: RequestKind
    semester: str | None
    professor: str | None
    resolved: Resolved
    need: Need
    detail: str | None
    status: Literal["open", "fulfilled"]
    # Só mês e ano.
    month: str
    mine: bool
    material_id: uuid.UUID | None


class SubjectRequests(BaseModel):
    # Docentes que já deram a matéria: o pedido só aceita escolher entre eles.
    professors: list[str]
    items: list[RequestItem]


def _scope(code: str) -> str:
    return f"material:{code}"


def _item(row: MaterialRequest, author: str, name: str) -> RequestItem:
    return RequestItem(
        id=row.id,
        subject=SubjectReference(code=row.subject_code, name=name),
        kind=row.kind,
        semester=row.semester,
        professor=row.professor,
        resolved=row.resolved,
        need=row.need,
        detail=row.detail,
        status=row.status,
        month=row.created_at.strftime("%Y-%m"),
        mine=owns(row.requester_key, author, _scope(row.subject_code)),
        material_id=row.material_id,
    )


def _urgency(item: RequestItem) -> int:
    """Mais urgentes primeiro; a ordenação é estável, então dentro de cada grupo vale o mais novo."""
    return {"prova": 0, "semana": 1, "sem_pressa": 2}[item.need]


async def _professors(session: AsyncSession, code: str) -> list[str]:
    rows = await session.scalars(
        select(Professor.name)
        .join(ClassroomProfessor, ClassroomProfessor.professor_id == Professor.id)
        .join(Classroom, Classroom.id == ClassroomProfessor.classroom_id)
        .where(Classroom.subject_code == code)
        .distinct()
        .order_by(Professor.name)
        .limit(80)
    )
    return list(rows)


async def fulfill(
    session: AsyncSession, request_id: str | uuid.UUID | None, code: str, material_id
) -> None:
    """Marca o pedido como atendido pelo material; ignora pedido que não existe ou já foi atendido."""
    if not request_id:
        return
    try:
        key = request_id if isinstance(request_id, uuid.UUID) else uuid.UUID(request_id)
    except ValueError:
        return
    await session.execute(
        update(MaterialRequest)
        .where(
            MaterialRequest.id == key,
            MaterialRequest.subject_code == code,
            MaterialRequest.status == "open",
        )
        .values(
            status="fulfilled",
            material_id=material_id,
            fulfilled_at=datetime.now(UTC),
        )
    )


class RequestService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db

    async def list(self, code: str, author: str) -> SubjectRequests:
        async def load(session: AsyncSession) -> SubjectRequests:
            subject = await session.get(Subject, code)
            if subject is None:
                raise HTTPException(404, "Matéria não encontrada.")
            rows = await session.scalars(
                select(MaterialRequest)
                .where(MaterialRequest.subject_code == code)
                .order_by(MaterialRequest.created_at.desc())
                .limit(100)
            )
            return SubjectRequests(
                professors=await _professors(session, code),
                items=sorted(
                    (_item(row, author, subject.name) for row in rows), key=_urgency
                ),
            )

        return await self._db.read(load)

    async def everyone(
        self, author: str, status: Literal["open", "fulfilled"], q: str | None
    ) -> list[RequestItem]:
        async def load(session: AsyncSession) -> list[RequestItem]:
            query = (
                select(MaterialRequest, Subject.name)
                .join(Subject, Subject.code == MaterialRequest.subject_code)
                .where(MaterialRequest.status == status)
                .order_by(MaterialRequest.created_at.desc())
                .limit(100)
            )
            if q:
                query = query.where(
                    Subject.code.contains(q.upper(), autoescape=True)
                    | contains_term(Subject.name, q)
                )
            return sorted(
                (
                    _item(row, author, name)
                    for row, name in await session.execute(query)
                ),
                key=_urgency,
            )

        return await self._db.read(load)

    async def create(self, code: str, author: str, body: RequestInput) -> RequestItem:
        key = resource_key(author)
        current = academic_calendar.current_regular_semester()
        oldest = academic_calendar.shift_regular_semester(current, -5)
        if body.semester and not (
            oldest
            <= body.semester
            <= academic_calendar.shift_regular_semester(current, 1)
        ):
            raise HTTPException(422, "Escolha um dos semestres da lista.")

        if body.detail:
            if _LINK.search(body.detail):
                raise HTTPException(
                    422, "Não inclua links, contatos ou redes sociais no pedido."
                )

            async def check_detail(session: AsyncSession) -> None:
                await reject_personal_data(session, body.detail)
                configured = await read_settings(session)
                folded = _fold(body.detail or "")
                if any(
                    re.search(rf"(?<!\w){re.escape(_fold(term))}(?!\w)", folded)
                    for term in configured.blocked_terms
                ):
                    raise HTTPException(
                        422, "O pedido contém termos não permitidos no momento."
                    )
                if configured.spam.mode != "off":
                    verdict = analyze(configured.spam, body.detail)
                    if verdict.blocked or (
                        configured.spam.mode == "block"
                        and verdict.score >= configured.spam.block_score
                    ):
                        raise SpamRejected(
                            "O pedido parece divulgação ou spam e não pôde ser publicado."
                        )
                    if configured.spam.mode == "block" and repeated(
                        "material_request", body.detail or "", configured.spam
                    ):
                        raise SpamRejected(
                            "O mesmo pedido já foi enviado há pouco tempo."
                        )

            await self._db.read(check_detail)

        async def write(session: AsyncSession) -> RequestItem:
            subject = await session.get(Subject, code)
            if subject is None:
                raise HTTPException(404, "Matéria não encontrada.")
            if body.professor and body.professor not in await _professors(
                session, code
            ):
                raise HTTPException(422, "Escolha um dos docentes da lista.")
            now = datetime.now(UTC)
            await session.execute(
                delete(MaterialRequest).where(
                    (
                        (MaterialRequest.status == "open")
                        & (MaterialRequest.created_at < now - timedelta(days=OPEN_DAYS))
                    )
                    | (
                        (MaterialRequest.status == "fulfilled")
                        & (
                            MaterialRequest.fulfilled_at
                            < now - timedelta(days=FULFILLED_DAYS)
                        )
                    )
                )
            )
            open_here = and_open = MaterialRequest.status == "open"
            total = await session.scalar(
                select(func.count(MaterialRequest.id)).where(
                    MaterialRequest.subject_code == code, open_here
                )
            )
            if (total or 0) >= MAX_OPEN_PER_SUBJECT:
                raise HTTPException(409, "Essa matéria já tem muitos pedidos abertos.")
            mine = await session.scalar(
                select(func.count(MaterialRequest.id)).where(
                    MaterialRequest.requester_key == key, and_open
                )
            )
            if (mine or 0) >= MAX_OPEN_PER_AUTHOR:
                raise HTTPException(
                    409,
                    f"Você já tem {MAX_OPEN_PER_AUTHOR} pedidos abertos. Feche algum antes de pedir outro.",
                )
            candidates = await session.scalars(
                select(MaterialRequest).where(
                    MaterialRequest.subject_code == code,
                    MaterialRequest.kind == body.kind,
                    MaterialRequest.semester.is_not_distinct_from(body.semester),
                    MaterialRequest.professor.is_not_distinct_from(body.professor),
                    MaterialRequest.resolved == body.resolved,
                    and_open,
                )
            )
            wanted = (body.detail or "").casefold()
            if any((row.detail or "").casefold() == wanted for row in candidates):
                raise HTTPException(409, "Esse pedido já está aberto.")
            row = MaterialRequest(
                subject_code=code,
                kind=body.kind,
                semester=body.semester,
                professor=body.professor,
                resolved=body.resolved,
                need=body.need,
                detail=body.detail,
                requester_key=key,
            )
            session.add(row)
            await session.flush()
            await session.refresh(row)
            return _item(row, author, subject.name)

        return await self._db.write(write)

    async def close(self, code: str, request_id: uuid.UUID, author: str) -> None:
        async def write(session: AsyncSession) -> None:
            row = await session.get(MaterialRequest, request_id)
            if (
                row is None
                or row.subject_code != code
                or not owns(row.requester_key, author, _scope(code))
            ):
                raise HTTPException(404, "Pedido não encontrado.")
            await session.delete(row)

        await self._db.write(write)
