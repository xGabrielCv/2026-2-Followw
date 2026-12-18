"""Como o app abre para quem chega: página inicial e tamanho padrão da tela, definidos no painel."""

import json
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

KEY = "app_entry"
PublicPage = Literal[
    "/",
    "/mais",
    "/ru",
    "/buscar",
    "/comunidade",
    "/calendario",
    "/mural-unb",
    "/guias",
    "/monitor-de-vagas",
    "/comparar-cursos",
    "/simulador-pas",
]
MemberPage = PublicPage | Literal["/turmas", "/perfil"]


class AppEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # quem chega sem login vê primeiro as opções; quem já entrou vê o próprio dia
    anonymous_page: PublicPage = "/mais"
    logged_page: MemberPage = "/"
    ui_scale_auto: int = Field(default=90, ge=75, le=120)
    ui_scale_mobile: int = Field(default=85, ge=75, le=120)
    ui_scale_desktop: int = Field(default=100, ge=75, le=120)
    dpo_preliminar_padrao: Literal["incluir", "fechados"] = "incluir"
    # período do Wrapped: `auto` segue o calendário; ou um ano (`2026`) ou semestre (`2026.2`)
    wrapped_period: str = Field(default="auto", pattern=r"^(auto|\d{4}(\.[123])?)$")


async def read_entry(session: AsyncSession) -> AppEntry:
    row = await session.get(SystemText, KEY)
    if row is None:
        return AppEntry()
    try:
        raw = json.loads(row.value)
        if isinstance(raw, dict):
            raw.pop("ui_scale", None)
        return AppEntry.model_validate(raw)
    except ValueError, ValidationError:
        return AppEntry()


async def save_entry(session: AsyncSession, entry: AppEntry) -> None:
    await session.merge(SystemText(key=KEY, value=entry.model_dump_json()))
