"""Como o app abre para quem chega: página inicial e tamanho padrão da tela, definidos no painel."""

import json
from datetime import date
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
)
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.db.texts import read_text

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
# a agenda do dia fica de fora: é o motivo de a tela existir
HomeSection = Literal["noticias", "lembretes", "ru", "semestre", "desempenho"]

_WINDOW = r"^(auto|\d{4}-\d{2}-\d{2}|(100|[1-9]?\d)%(@\d{4}\.\d)?)$"


class AppEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # quem chega sem login vê primeiro as opções; quem já entrou vê o próprio dia
    anonymous_page: PublicPage = "/mais"
    logged_page: MemberPage = "/"
    ui_scale_auto: int = Field(default=90, ge=75, le=120)
    ui_scale_mobile: int = Field(default=85, ge=75, le=120)
    ui_scale_desktop: int = Field(default=100, ge=75, le=120)
    dpo_preliminar_padrao: Literal["incluir", "fechados"] = "incluir"
    # contagem até as aulas de verão no cartão da Início: ninguém, todos ou só quem tem turma
    home_summer_countdown: Literal["desligado", "todos", "turmas"] = "desligado"
    # o que a Início não mostra
    home_hidden: Annotated[list[HomeSection], Field(max_length=5)] = []
    # o campus com que a Comunidade abre: o do aluno ou todos
    community_campus: Literal["meu", "todos"] = "meu"
    # período do Wrapped: `auto` segue o calendário; ou um ano (`2026`) ou semestre (`2026.2`)
    wrapped_period: str = Field(default="auto", pattern=r"^(auto|\d{4}(\.[123])?)$")
    # quando o Wrapped abre e fecha: `auto` (sem restrição), uma data (`2026-12-20`) ou um
    # percentual do semestre (`98%`): na abertura, do último semestre do período; no fechamento,
    # do semestre regular seguinte. `98%@2026.2` escolhe o semestre (inclusive o de férias)
    wrapped_opens: str = Field(default="98%", pattern=_WINDOW)
    wrapped_closes: str = Field(default="10%", pattern=_WINDOW)

    @field_validator("home_hidden")
    @classmethod
    def _once_each(cls, value: list[HomeSection]) -> list[HomeSection]:
        return sorted(set(value))

    @field_validator("wrapped_opens", "wrapped_closes")
    @classmethod
    def _valid_date(cls, value: str) -> str:
        if value[:1].isdigit() and "%" not in value:
            date.fromisoformat(value)  # data que não existe vira 422
        return value


async def read_entry(session: AsyncSession) -> AppEntry:
    raw_text = await read_text(session, KEY)
    if raw_text is None:
        return AppEntry()
    try:
        raw = json.loads(raw_text)
        if isinstance(raw, dict):
            raw.pop("ui_scale", None)
        return AppEntry.model_validate(raw)
    except ValueError, ValidationError:
        return AppEntry()


async def save_entry(session: AsyncSession, entry: AppEntry) -> None:
    await session.merge(SystemText(key=KEY, value=entry.model_dump_json()))
