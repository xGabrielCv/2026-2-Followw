"""Aprovação prévia: o envio fica cifrado numa fila e só vira conteúdo público se for aprovado.

Nada do que ainda está em análise entra nas tabelas que o aplicativo lê. A fila guarda só o conteúdo
e o verificador aleatório daquela publicação (o mesmo que ela teria depois de publicada).
"""

import json
import re
import unicodedata
import uuid
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Literal, NamedTuple

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.main import after_commit
from api.db.models import (
    ClassroomGroup,
    ForumPost,
    ForumReply,
    LostItem,
    Material,
    PendingSubmission,
    ProfessorReview,
    SystemText,
    Tutorial,
)
from api.modules.community.personal_data import (
    PersonalDataRules,
    reject_identifiable,
    reject_identifiable_file,
)
from api.modules.community.spam import SpamRejected, SpamRules, analyze, repeated
from api.storage import material_storage

Kind = Literal[
    "forum_post",
    "forum_reply",
    "review",
    "material",
    "lost_item",
    "class_group",
    "tutorial",
]
Action = Literal["new", "edit"]
KINDS: dict[Kind, str] = {
    "forum_post": "Dúvidas e posts",
    "forum_reply": "Respostas do fórum",
    "review": "Avaliações de docentes",
    "material": "Materiais das matérias",
    "lost_item": "Achados e perdidos",
    "class_group": "Grupos das turmas",
    "tutorial": "Guias",
}
SETTINGS_KEY = "moderation_settings"
HELD_HEADER = "X-Followw-Review-Time"
# Sem isto, envios automáticos encheriam a fila e o disco antes de alguém olhar.
MAX_PENDING_PER_KIND = 500
_LINK = re.compile(r"(https?://|www\.)\S", re.IGNORECASE)


class ModerationSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # Só os guias nasceram com aprovação; o resto publica na hora até o administrador ligar.
    kinds: dict[Kind, bool] = Field(default_factory=dict)
    review_hours: int = Field(default=24, ge=1, le=720)
    max_pending_per_kind: int = Field(default=500, ge=20, le=1000)
    blocked_terms: list[str] = Field(default_factory=list, max_length=200)
    hold_links: bool = False
    expire_days: int = Field(default=0, ge=0, le=90)
    personal_data: PersonalDataRules = Field(default_factory=PersonalDataRules)
    spam: SpamRules = Field(default_factory=SpamRules)

    @field_validator("blocked_terms")
    @classmethod
    def clean_terms(cls, value: list[str]) -> list[str]:
        terms = sorted({" ".join(term.split()) for term in value if term.strip()})
        if any(not 3 <= len(term) <= 60 for term in terms):
            raise ValueError("Cada palavra bloqueada precisa de 3 a 60 caracteres.")
        return terms

    def requires_approval(self, kind: Kind) -> bool:
        return self.kinds.get(kind, kind == "tutorial")


class Held(NamedTuple):
    item_id: uuid.UUID
    hours: int


def review_time(hours: int) -> str:
    if hours % 24 == 0:
        days = hours // 24
        return "1 dia" if days == 1 else f"{days} dias"
    return "1 hora" if hours == 1 else f"{hours} horas"


async def read_settings(session: AsyncSession) -> ModerationSettings:
    row = await session.get(SystemText, SETTINGS_KEY)
    if row is None:
        return ModerationSettings()
    try:
        return ModerationSettings.model_validate_json(row.value)
    except ValidationError:
        # Configuração ilegível não pode publicar o que deveria esperar aprovação.
        return ModerationSettings(kinds=dict.fromkeys(KINDS, True))


def _fold(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


async def reject_personal_data(session: AsyncSession, *texts: str | None) -> None:
    """Para o que não passa pela fila (chamados e denúncias): as mesmas regras do painel."""
    reject_identifiable((await read_settings(session)).personal_data, *texts)


async def reject_personal_file(session: AsyncSession, content: str) -> None:
    reject_identifiable_file((await read_settings(session)).personal_data, content)


async def hold_hours(
    session: AsyncSession,
    kind: Kind,
    *texts: str | None,
    scan_only: tuple[str | None, ...] = (),
) -> int | None:
    """Horas estimadas se este envio precisa de aprovação; `None` se publica na hora.

    Todo texto publicado passa por aqui, então é também onde dados pessoais são barrados.
    `scan_only` (ex.: o texto de dentro de um arquivo) entra só no spam e nos termos bloqueados:
    o dado pessoal dentro de arquivos tem a sua própria checagem, mais branda.
    """
    settings = await read_settings(session)
    reject_identifiable(settings.personal_data, *texts)
    everything = (*texts, *scan_only)
    spam_held = await _spam_decision(session, settings, kind, everything)
    content = _fold(" ".join(value for value in everything if value))
    if (
        spam_held
        or settings.requires_approval(kind)
        or (settings.hold_links and _LINK.search(content))
        or any(
            re.search(rf"(?<!\w){re.escape(_fold(term))}(?!\w)", content)
            for term in settings.blocked_terms
        )
    ):
        return settings.review_hours
    return None


_FLOOD_MODELS: dict[str, type] = {
    "forum_post": ForumPost,
    "forum_reply": ForumReply,
    "review": ProfessorReview,
    "material": Material,
    "lost_item": LostItem,
    "class_group": ClassroomGroup,
    "tutorial": Tutorial,
}


async def _spam_decision(
    session: AsyncSession,
    settings: ModerationSettings,
    kind: Kind,
    texts: tuple[str | None, ...],
) -> bool:
    """Aplica o filtro de spam: recusa, segura para aprovação ou só deixa passar (o painel sinaliza)."""
    rules = settings.spam
    if rules.mode == "off":
        return False
    verdict = analyze(rules, *texts)
    joined = " ".join(value for value in texts if value)
    if rules.duplicate_limit and repeated(joined) > rules.duplicate_limit:
        verdict.score = min(100, verdict.score + 50)
        verdict.reasons.append("O mesmo texto chegou várias vezes em poucos minutos")
    if verdict.blocked or (
        rules.mode == "block" and verdict.score >= rules.block_score
    ):
        raise SpamRejected(verdict.reasons)
    if rules.mode in {"hold", "block"} and verdict.score >= rules.hold_score:
        return True
    if rules.mode in {"hold", "block"} and rules.flood_threshold:
        since = datetime.now(UTC) - timedelta(minutes=10)
        model = _FLOOD_MODELS.get(kind)
        recent = 0
        if model is not None:
            recent += int(
                await session.scalar(
                    select(func.count())
                    .select_from(model)
                    .where(model.created_at >= since)
                )
                or 0
            )
        recent += int(
            await session.scalar(
                select(func.count())
                .select_from(PendingSubmission)
                .where(
                    PendingSubmission.kind == kind,
                    PendingSubmission.created_at >= since,
                )
            )
            or 0
        )
        if recent >= rules.flood_threshold:
            return True
    return False


async def pending(
    session: AsyncSession, kind: Kind, target_id: str | None = None
) -> list[tuple[PendingSubmission, dict]]:
    query = select(PendingSubmission).where(PendingSubmission.kind == kind)
    if target_id is not None:
        query = query.where(PendingSubmission.target_id == target_id)
    return [(row, json.loads(row.payload)) for row in await session.scalars(query)]


async def discard(session: AsyncSession, row: PendingSubmission) -> None:
    if row.storage_key and row.action == "new":
        after_commit(session, partial(material_storage().delete, row.storage_key))
    await session.execute(
        delete(PendingSubmission).where(PendingSubmission.id == row.id)
    )


async def purge_expired_submissions(
    session: AsyncSession, *, days: int | None = None
) -> int:
    if days is None:
        days = (await read_settings(session)).expire_days
    if not days:
        return 0
    cutoff = datetime.now(UTC) - timedelta(days=days)
    if (
        await session.scalar(
            select(PendingSubmission.id)
            .where(PendingSubmission.created_at < cutoff)
            .limit(1)
        )
        is None
    ):
        return 0
    rows = list(
        await session.scalars(
            select(PendingSubmission).where(PendingSubmission.created_at < cutoff)
        )
    )
    for row in rows:
        await discard(session, row)
    return len(rows)


async def hold(
    session: AsyncSession,
    kind: Kind,
    payload: dict,
    *,
    hours: int,
    item_id: uuid.UUID | None = None,
    action: Action = "new",
    target_id: str | None = None,
    owner_key: str | None = None,
    storage_key: str | None = None,
    size: int = 0,
) -> Held:
    settings = await read_settings(session)
    await purge_expired_submissions(session, days=settings.expire_days)
    count = await session.scalar(
        select(func.count(PendingSubmission.id)).where(PendingSubmission.kind == kind)
    )
    if (count or 0) >= settings.max_pending_per_kind:
        raise HTTPException(
            409, "Há muitos envios aguardando análise. Tente de novo mais tarde."
        )
    row = PendingSubmission(
        id=item_id or uuid.uuid4(),
        kind=kind,
        action=action,
        target_id=target_id,
        payload=json.dumps(payload, ensure_ascii=False, default=str),
        owner_key=owner_key,
        storage_key=storage_key,
        size=size,
    )
    session.add(row)
    await session.flush()
    return Held(row.id, hours)


def held_response(held: Held, *, created: bool = True) -> JSONResponse:
    headers = {HELD_HEADER: review_time(held.hours)}
    if created:
        headers["X-Created-Id"] = str(held.item_id)
    return JSONResponse(
        {
            "held": True,
            "id": str(held.item_id),
            "review_time": review_time(held.hours),
        },
        status_code=202,
        headers=headers,
    )
