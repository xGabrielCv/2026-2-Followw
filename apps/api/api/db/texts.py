"""Leitura em lote de chaves de `system_texts` dentro de uma mesma sessão."""

from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

_CACHE_KEY = "preloaded_system_texts"


async def preload_texts(
    session: AsyncSession, keys: Iterable[str]
) -> dict[str, str | None]:
    wanted = tuple(dict.fromkeys(keys))
    if not wanted:
        return {}
    rows = dict(
        (
            await session.execute(
                select(SystemText.key, SystemText.value).where(
                    SystemText.key.in_(wanted)
                )
            )
        ).all()
    )
    loaded: dict[str, str | None] = {key: rows.get(key) for key in wanted}
    cache = session.info.setdefault(_CACHE_KEY, {})
    cache.update(loaded)
    return loaded


async def read_text(session: AsyncSession, key: str) -> str | None:
    cache = session.info.get(_CACHE_KEY)
    if cache is not None and key in cache:
        return cache[key]
    row = await session.get(SystemText, key)
    return row.value if row is not None else None
