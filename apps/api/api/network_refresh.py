"""Mantém em dia, sozinho, as listas de rede em uso: a do Brasil e as públicas ligadas."""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError

from api import network_guard as guard
from api.core.config import settings
from api.db.context import apply_context, use_context
from api.db.main import async_session
from api.db.models import SystemText
from api.logger import event
from api.modules.admin import network

MAX_AGE = timedelta(days=7)
_EVERY = 6 * 3600
_RETRY_MISSING = 60


async def _download(name: str) -> list[str]:
    if name == "brazil":
        ranges = await asyncio.to_thread(
            network.parse_brazil, await network.download_registry()
        )
        network.complete(ranges, network.MIN_RANGES)
        return ranges
    ranges = []
    for url in network.LIST_SOURCES[name]:
        ranges += await asyncio.to_thread(
            network.parse_list, await network.download(url)
        )
    network.complete(ranges, network.MIN_LIST[name])
    return ranges


async def _wanted() -> list[tuple[str, str]]:
    """(nome, chave) de cada lista em uso que está faltando ou velha."""
    async with async_session() as session:
        row = await session.get(SystemText, guard.SETTINGS_KEY)
        rules = guard.read_settings_value(row.value if row else None)
        used = [
            (name, guard.LIST_PREFIX + name) for name, on in rules.lists.items() if on
        ]
        if rules.brazil_only or settings.brazil_only:
            used.append(("brazil", guard.BRAZIL_KEY))
        limit = datetime.now(UTC) - MAX_AGE
        stale = []
        for name, key in used:
            saved = await session.get(SystemText, key)
            if saved is None or saved.updated_at < limit:
                stale.append((name, key))
        return stale


async def refresh_once() -> int:
    """Baixa o que estiver vencido; a falha de uma lista mantém a anterior."""
    updated = 0
    for name, key in await _wanted():
        try:
            ranges = await _download(name)
            with use_context(scope="admin"):
                async with async_session.begin() as session:
                    await apply_context(session)
                    await network.save(session, key, "\n".join(ranges))
        except (HTTPException, SQLAlchemyError, OSError, TimeoutError) as error:
            event(
                "network.refresh_failed",
                level=logging.WARNING,
                error_type=type(error).__name__,
            )
            continue
        updated += 1
    if updated:
        guard.invalidate()
    return updated


async def _next_wait() -> int:
    """Lista exigida que ainda não existe é buscada de novo logo; a velha pode esperar."""
    wanted = await _wanted()
    async with async_session() as session:
        for _, key in wanted:
            if await session.get(SystemText, key) is None:
                return _RETRY_MISSING
    return _EVERY


async def refresh_loop() -> None:
    while True:
        wait = _RETRY_MISSING
        try:
            await refresh_once()
            wait = await _next_wait()
        except (SQLAlchemyError, OSError, TimeoutError) as error:
            event(
                "network.refresh_failed",
                level=logging.WARNING,
                error_type=type(error).__name__,
            )
        await asyncio.sleep(wait)
