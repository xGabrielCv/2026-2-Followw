"""Como a escolha de vínculo se comporta. Sem dado de ninguém: só as opções do painel."""

from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

KEY = "link_config"


class LinkConfig(BaseModel):
    allow_switch: bool = True
    # entra sem perguntar quando só um dos vínculos pode ser usado
    auto_single: bool = True
    hide_unsupported: bool = False
    hide_inactive: bool = False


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
