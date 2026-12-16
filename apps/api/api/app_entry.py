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
]
MemberPage = PublicPage | Literal["/turmas", "/perfil"]


class AppEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # quem chega sem login vê primeiro as opções; quem já entrou vê o próprio dia
    anonymous_page: PublicPage = "/mais"
    logged_page: MemberPage = "/"
    ui_scale: int = Field(default=100, ge=80, le=120)


async def read_entry(session: AsyncSession) -> AppEntry:
    row = await session.get(SystemText, KEY)
    if row is None:
        return AppEntry()
    try:
        return AppEntry.model_validate(json.loads(row.value))
    except ValueError, ValidationError:
        return AppEntry()


async def save_entry(session: AsyncSession, entry: AppEntry) -> None:
    await session.merge(SystemText(key=KEY, value=entry.model_dump_json()))
