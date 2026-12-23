"""Respostas públicas iguais para todos, prontas por poucos segundos em cada processo.

Só para o que não depende de quem pede: monta uma vez, reaproveita os bytes e responde 304 a
quem já tem a mesma versão.
"""

import hashlib
import time
from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from pydantic import BaseModel

from api.core.config import settings
from api.resilience import SingleFlight

_entries: dict[str, tuple[float, bytes, str]] = {}
_FLIGHT = SingleFlight()


def _ttl() -> float:
    if settings.public_cache_seconds is not None:
        return settings.public_cache_seconds
    # nos testes, cada pedido relê o banco
    return 0 if settings.environment == "testing" else 3


def clear() -> None:
    _entries.clear()


async def public_json(
    request: Request, key: str, build: Callable[[], Awaitable[BaseModel]]
) -> Response:
    entry = _entries.get(key)
    if entry is None or entry[0] <= time.monotonic():

        async def render() -> tuple[float, bytes, str]:
            body = (await build()).model_dump_json().encode()
            etag = f'"{hashlib.sha256(body).hexdigest()[:32]}"'
            _entries[key] = fresh = (time.monotonic() + _ttl(), body, etag)
            return fresh

        entry = await _FLIGHT.run(key, render)
    _, body, etag = entry
    headers = {"Cache-Control": "no-cache", "ETag": etag}
    # o proxy pode marcar a ETag como fraca depois de comprimir
    known = request.headers.get("if-none-match", "")
    if etag in {item.strip().removeprefix("W/") for item in known.split(",")}:
        return Response(status_code=304, headers=headers)
    return Response(body, media_type="application/json", headers=headers)
