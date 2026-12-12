"""Tetos ajustáveis da comunidade; a administração só reduz os máximos seguros.

A exceção é a folga por rede, que aumenta as cotas quando muitos alunos dividem um IP.
"""

import time

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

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


_MULTIPLIER_SECONDS = 30
_multiplier: tuple[float, int] = (0.0, 1)


def forget_cached_limits() -> None:
    global _multiplier
    _multiplier = (0.0, 1)


async def network_quota_multiplier(db) -> int:
    """Lido a cada publicação, então fica alguns segundos em memória."""
    global _multiplier
    expires, value = _multiplier
    if time.monotonic() >= expires:
        value = (await db.read(read_limits)).network_quota_multiplier
        _multiplier = (time.monotonic() + _MULTIPLIER_SECONDS, value)
    return value
