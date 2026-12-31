"""Tetos ajustáveis da comunidade; a administração só reduz os máximos seguros.

A exceção é a folga por rede, que aumenta as cotas quando muitos alunos dividem um IP.
"""

import asyncio
import time

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.logger import event

KEY = "community_limits"


class CommunityLimits(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    lost_storage_gb: int = Field(default=5, ge=1, le=500)
    lost_archive_days: int = Field(default=0, ge=0, le=365)
    lost_expiry_days: int = Field(default=0, ge=0, le=365)
    lost_photos: int = Field(default=4, ge=0, le=4)
    lost_total_mb: int = Field(default=20, ge=1, le=20)
    materials_file_mb: int = Field(default=20, ge=1, le=20)
    materials_per_subject: int = Field(default=30, ge=1, le=30)
    materials_subject_mb: int = Field(default=30, ge=1, le=30)
    # Teto global do projeto em GB (apenas no administrador).
    materials_total_gb: int = Field(default=50, ge=1, le=500)
    forum_replies: int = Field(default=500, ge=1, le=500)
    # Autorizações de envio por navegador, matéria e dia (não é um limite por aluno).
    upload_attempts_per_day: int = Field(default=10, ge=1, le=10)
    tutorials_pending: int = Field(default=60, ge=1, le=60)
    # Pedido de material sem resposta some da lista depois deste prazo.
    requests_open_days: int = Field(default=180, ge=30, le=180)
    # Até quando o aluno pode reabrir um chamado encerrado.
    ticket_reopen_days: int = Field(default=30, ge=7, le=90)
    # Multiplica as cotas de publicação por rede: muita gente sai pelo mesmo IP no campus.
    network_quota_multiplier: int = Field(default=1, ge=1, le=20)


async def read_limits(session: AsyncSession) -> CommunityLimits:
    row = await session.get(SystemText, KEY)
    try:
        return (
            CommunityLimits.model_validate_json(row.value) if row else CommunityLimits()
        )
    except ValidationError:
        raise HTTPException(
            503, "Os limites da comunidade precisam ser conferidos pela administração."
        ) from None


QUOTAS_KEY = "publish_quotas"
# Cotas de criação por rede que a administração pode ajustar: grupo -> rótulo. Quem registra o valor
# padrão é o próprio `publish_quota` de cada rota; o painel lista o que estiver registrado.
QUOTA_LABELS = {
    "groups": "Grupos das turmas",
    "forum": "Dúvidas, posts e respostas",
    "lost-items": "Achados e perdidos (criar)",
    "lost-updates": "Achados e perdidos (atualizar)",
    "materials": "Materiais das matérias",
    "material_requests": "Pedidos de material",
    "reviews": "Avaliações de docentes",
    "reports": "Denúncias",
    "support": "Chamados de suporte",
    "tutorials": "Guias",
}
QUOTA_REGISTRY: dict[str, tuple[str, int]] = {}


def quota_key(group: str, limit: int) -> str:
    return f"{group}:{limit}"


def register_quota(group: str, limit: int) -> None:
    QUOTA_REGISTRY[quota_key(group, limit)] = (group, limit)


def default_day(limit: int) -> int:
    """Teto por dia, de partida: o dobro da cota da hora (quem usa de verdade nunca chega perto)."""
    return limit * 2


class QuotaOverride(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    hour: int = Field(ge=1, le=2000)
    # 0 desliga o teto diário
    day: int = Field(ge=0, le=20000)


class PublishQuotas(BaseModel):
    model_config = ConfigDict(extra="forbid")
    overrides: dict[str, QuotaOverride] = Field(default_factory=dict)
    # Rajada: envios por minuto de uma mesma rede em qualquer tipo de criação (0 desliga).
    burst_per_minute: int = Field(default=20, ge=0, le=500)


async def read_quotas(session: AsyncSession) -> PublishQuotas:
    row = await session.get(SystemText, QUOTAS_KEY)
    try:
        return PublishQuotas.model_validate_json(row.value) if row else PublishQuotas()
    except ValidationError:
        event("community_limits.invalid_quotas", level=30)
        return PublishQuotas()


_quotas: tuple[float, PublishQuotas] = (0.0, PublishQuotas())
_quotas_lock = asyncio.Lock()


def forget_cached_quotas() -> None:
    global _quotas
    _quotas = (0.0, PublishQuotas())
    forget_cached_limits()


async def effective_quota(db, group: str, limit: int) -> tuple[int, int, int]:
    """(por hora, por dia, por minuto) desta rota: o que a administração definiu ou o padrão."""
    global _quotas
    expires, value = _quotas
    if time.monotonic() >= expires:
        async with _quotas_lock:
            expires, value = _quotas
            if time.monotonic() >= expires:
                value = await db.read(read_quotas)
                _quotas = (time.monotonic() + _MULTIPLIER_SECONDS, value)
    override = value.overrides.get(quota_key(group, limit))
    if override is None:
        return limit, default_day(limit), value.burst_per_minute
    return override.hour, override.day, value.burst_per_minute


_MULTIPLIER_SECONDS = 30
_multiplier: tuple[float, int] = (0.0, 1)
_multiplier_lock = asyncio.Lock()


def forget_cached_limits() -> None:
    global _multiplier
    _multiplier = (0.0, 1)


async def network_quota_multiplier(db) -> int:
    """Lido a cada publicação, então fica alguns segundos em memória."""
    global _multiplier
    expires, value = _multiplier
    if time.monotonic() >= expires:
        async with _multiplier_lock:
            expires, value = _multiplier
            if time.monotonic() >= expires:
                value = (await db.read(read_limits)).network_quota_multiplier
                _multiplier = (time.monotonic() + _MULTIPLIER_SECONDS, value)
    return value
