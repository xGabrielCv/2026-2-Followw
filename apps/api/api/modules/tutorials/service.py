"""Guias escritos pela comunidade (estágio, matrícula, documentos...), publicados após aprovação."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, StringConstraints
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only

from api.anonymous import resource_key
from api.community_limits import read_limits
from api.crypto import matches
from api.db.main import DatabaseDep
from api.db.models import Tutorial
from api.inline import inline
from api.modules.community.review_queue import hold_hours, review_time

Category = Literal[
    "matricula",
    "estagio",
    "documentos",
    "auxilios",
    "campus",
    "sigaa",
    "intercambio",
    "pesquisa",
    "extensao",
    "bolsas",
    "saude",
    "vida",
    "outros",
]
# Para quem o guia serve; "todos" quando vale para qualquer fase do curso.
Level = Literal["todos", "calouro", "veterano", "formando"]
# Guias do mesmo aluno esperando aprovação ao mesmo tempo.
# Sem identificar quem enviou, o teto é da fila inteira (a moderação decide); por origem de rede há
# também uma cota por hora no roteador.
MAX_PENDING_TOTAL = 60
_SCOPE = "tutorials"


class TutorialInput(BaseModel):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=100)
    ]
    summary: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=10, max_length=240)
    ]
    body: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=50, max_length=20_000)
    ]
    category: Category
    level: Level = "todos"


class TutorialItem(BaseModel):
    id: uuid.UUID
    title: str
    summary: str
    category: Category
    level: Level = "todos"
    published_at: datetime | None


class TutorialDetails(TutorialItem):
    body: str


class TutorialSubmitted(BaseModel):
    id: uuid.UUID
    status: Literal["pending", "approved"] = "pending"
    # Tempo médio de análise, quando o guia fica na fila.
    review_time: str | None = None


def _item(tutorial: Tutorial) -> TutorialItem:
    return TutorialItem(
        id=tutorial.id,
        title=tutorial.title,
        summary=tutorial.summary,
        category=tutorial.category,
        level=tutorial.level or "todos",
        published_at=tutorial.approved_at,
    )


class TutorialService:
    def __init__(self, db: DatabaseDep) -> None:
        self._db = db

    async def list(
        self, category: Category | None, q: str | None, level: Level | None = None
    ) -> list[TutorialItem]:
        async def load(session: AsyncSession) -> list[TutorialItem]:
            query = (
                select(Tutorial)
                .options(
                    load_only(
                        Tutorial.id,
                        Tutorial.title,
                        Tutorial.summary,
                        Tutorial.category,
                        Tutorial.level,
                        Tutorial.approved_at,
                    )
                )
                .where(Tutorial.status == "approved")
            )
            if category:
                query = query.where(Tutorial.category == category)
            if level:
                # Guia "para todos" serve a qualquer fase.
                query = query.where(Tutorial.level.in_([level, "todos"]))
            rows = await session.scalars(
                query.order_by(Tutorial.approved_at.desc()).limit(500)
            )
            # Título e resumo são cifrados no banco: a busca é feita já decifrada.
            return [
                _item(tutorial)
                for tutorial in rows
                if not q or matches(q, tutorial.title, tutorial.summary)
            ]

        return await self._db.read(load)

    async def get(self, tutorial_id: uuid.UUID) -> TutorialDetails:
        async def load(session: AsyncSession) -> TutorialDetails:
            tutorial = await session.get(Tutorial, tutorial_id)
            if tutorial is None or tutorial.status != "approved":
                raise HTTPException(404, "Guia não encontrado.")
            return TutorialDetails(**_item(tutorial).model_dump(), body=tutorial.body)

        return await self._db.read(load)

    async def submit(self, author: str, body: TutorialInput) -> TutorialSubmitted:
        key = resource_key(author)

        async def write(session: AsyncSession) -> TutorialSubmitted:
            await session.execute(text("SELECT pg_advisory_xact_lock(865942122)"))
            pending = await session.scalar(select(func.followw_pending_tutorials()))
            if (pending or 0) >= min(
                MAX_PENDING_TOTAL, (await read_limits(session)).tutorials_pending
            ):
                raise HTTPException(
                    409,
                    "Há guias demais esperando aprovação. Tente de novo mais tarde.",
                )
            hours = await hold_hours(
                session, "tutorial", body.title, body.summary, body.body
            )
            tutorial = Tutorial(
                **body.model_dump(),
                author_key=key,
                status="pending" if hours else "approved",
                approved_at=None if hours else datetime.now(UTC),
            )
            session.add(tutorial)
            await session.flush()
            return TutorialSubmitted(
                id=tutorial.id,
                status=tutorial.status,
                review_time=review_time(hours) if hours else None,
            )

        return await self._db.write(write)


TutorialServiceDep = Annotated[TutorialService, inline(TutorialService)]
