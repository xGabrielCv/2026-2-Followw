"""Como a escolha de vínculo se comporta. Sem dado de ninguém: só as opções do painel."""

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

KEY = "link_config"


class LinkConfig(BaseModel):
    allow_switch: bool = True
    # entra sem perguntar quando só um dos vínculos pode ser usado
    auto_single: bool = True
    hide_unsupported: bool = False
    hide_inactive: bool = False
    # por quantos dias o aparelho lembra o vínculo escolhido; 0 pergunta sempre
    remember_days: int = Field(default=90, ge=0, le=365)
    # texto da janela de escolha; vazio usa o padrão
    message: str = Field(default="", max_length=200)


async def read_link_config(session: AsyncSession) -> LinkConfig:
    row = await session.get(SystemText, KEY)
    if row is None:
        return LinkConfig()
    try:
        return LinkConfig.model_validate_json(row.value)
    except ValidationError:
        return LinkConfig()


async def save_link_config(session: AsyncSession, config: LinkConfig) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))
