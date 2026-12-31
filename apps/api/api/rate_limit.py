import asyncio
import hmac
import logging
import os
from dataclasses import dataclass
from ipaddress import ip_address, ip_network
from math import ceil
from time import time

from fastapi import Depends, HTTPException
from starlette._utils import get_route_path
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send
from upstash_ratelimit.asyncio import FixedWindow, Ratelimit, Response

from api.community_limits import (
    effective_quota,
    network_quota_multiplier,
    quota_key,
    register_quota,
)
from api.cookies import derive_key
from api.core.config import settings
from api.db.main import DatabaseDep
from api.logger import event
from api.redis import redis_client


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] == "OPTIONS":
            await self.app(scope, receive, send)
            return

        method = scope["method"]
        path = get_route_path(scope).rstrip("/")
        group, limit = _quota(method, path)
        try:
            result = await _limit(
                group,
                _bucket(_client_host(Request(scope))),
                limit,
                settings.rate_limit_window_seconds,
                shared=group == "login",
            )
        except HTTPException as error:
            await JSONResponse(
                status_code=error.status_code,
                content={"detail": error.detail},
                headers=error.headers,
            )(scope, receive, send)
            return
        if result is not None and not result.allowed:
            # Sair sempre apaga os cookies; só a chamada ao SIGAA fica de fora.
            if method == "DELETE" and path == "/auth/sigaa":
                scope.setdefault("state", {})["rate_limited"] = True
            else:
                response = JSONResponse(
                    status_code=429,
                    content={"detail": "Too many requests"},
                    headers=_retry_headers(result),
                )
                await response(scope, receive, send)
                return

        await self.app(scope, receive, send)


def _quota(method: str, path: str) -> tuple[str, int]:
    return {
        ("POST", "/auth/sigaa"): ("login", settings.rate_limit_login_requests),
        ("POST", "/auth/sigaa/refresh"): (
            "refresh",
            settings.rate_limit_refresh_requests,
        ),
    }.get((method, path), ("api", settings.rate_limit_requests))


async def limit_registration(registration: str) -> None:
    """Cota de tentativas por matrícula, de qualquer IP, além da cota de login do IP."""
    result = await _limit(
        "registration",
        registration,
        settings.rate_limit_registration_requests,
        settings.rate_limit_registration_window_seconds,
        shared=True,
    )
    if result is not None and not result.allowed:
        raise HTTPException(
            status_code=429,
            detail="Too many requests",
            headers=_retry_headers(result),
        )


async def limit_by(group: str, key: str, limit: int, window_seconds: int) -> None:
    """Cota própria de um recurso (ex.: tentativas de recuperação de um chamado), de qualquer IP."""
    result = await _limit(group, key, limit, window_seconds, shared=True)
    if result is not None and not result.allowed:
        raise HTTPException(
            status_code=429,
            detail="Too many requests",
            headers=_retry_headers(result),
        )


def _retry_headers(result: Response | _MemoryResult) -> dict[str, str]:
    return {
        "Retry-After": str(max(1, ceil(result.reset - time()))),
        "Cache-Control": "no-store",
    }


@dataclass
class _Window:
    reset: float
    count: int


@dataclass(frozen=True)
class _MemoryResult:
    allowed: bool
    reset: float


# Sem Redis em produção (ex.: uma VPS só), a cota fica na memória do processo.
_MEMORY: dict[tuple[str, str], _Window] = {}
_MEMORY_MAX_KEYS = 200_000
_LAST_MEMORY_PRUNE = 0.0
_LAST_PG_PRUNE: dict[str, int] = {}


def status() -> dict[str, object]:
    backend = "redis" if redis_client() is not None else settings.rate_limit_backend
    return {
        "backend": backend,
        "memory_keys": len(_MEMORY),
        "memory_max_keys": _MEMORY_MAX_KEYS,
    }


def _memory_limit(group: str, key: str, limit: int, window: int) -> _MemoryResult:
    global _LAST_MEMORY_PRUNE
    now = time()
    cap = (
        _MEMORY_MAX_KEYS - (_MEMORY_MAX_KEYS // 10)
        if group == "api"
        else _MEMORY_MAX_KEYS
    )
    if len(_MEMORY) >= cap and now - _LAST_MEMORY_PRUNE >= 5.0:
        _LAST_MEMORY_PRUNE = now
        for stale in [k for k, w in _MEMORY.items() if now >= w.reset]:
            del _MEMORY[stale]
    current = _MEMORY.get((group, key))
    if current is None or now >= current.reset:
        if current is None and len(_MEMORY) >= cap:
            return _MemoryResult(False, now + window)
        current = _MEMORY[(group, key)] = _Window((now // window + 1) * window, 0)
    current.count += 1
    return _MemoryResult(current.count <= limit, current.reset)


async def _postgres_limit(
    identifier: str, group: str, limit: int, window: int
) -> _MemoryResult:
    """Contagem atômica compartilhada: dois workers (ou duas réplicas) nunca somam cotas separadas."""
    from sqlalchemy import text

    from api.db.context import apply_context, use_context
    from api.db.main import async_session

    now = int(time())
    start = now // window * window
    prefix = f"{group}:{window}:"
    async with async_session.begin() as session:
        with use_context(scope="rate_limit"):
            await apply_context(session)
        count = await session.scalar(
            text(
                "INSERT INTO rate_windows (bucket, window_start, count) VALUES (:b, :w, 1) "
                "ON CONFLICT (bucket, window_start) DO UPDATE SET count = rate_windows.count + 1 "
                "RETURNING count"
            ),
            {"b": f"{prefix}{identifier}", "w": start},
        )
        # Limpa no máximo uma vez por janela por grupo, mesmo em rotas de baixo movimento.
        last_pruned = _LAST_PG_PRUNE.get(prefix)
        if last_pruned is None or now - last_pruned >= max(60, window):
            _LAST_PG_PRUNE[prefix] = now
            await session.execute(
                text(
                    "DELETE FROM rate_windows "
                    "WHERE starts_with(bucket, :prefix) AND window_start < :old"
                ),
                {"prefix": prefix, "old": start - 2 * window},
            )
    return _MemoryResult((count or 0) <= limit, start + window)


async def _limit(
    group: str, key: str, limit: int, window: int, *, shared: bool = False
) -> Response | _MemoryResult:
    identifier = hmac.digest(
        derive_key("followw:rate-limit"), key.encode(), "sha256"
    ).hex()
    # Conta também durante operação normal para impedir cota nova ao cair o Redis.
    local = _memory_limit(group, identifier, limit, window)
    if not local.allowed:
        return local
    redis = redis_client()
    if redis is None:
        if shared and settings.rate_limit_backend == "postgres":
            try:
                async with asyncio.timeout(settings.redis_timeout_seconds + 1):
                    return await _postgres_limit(identifier, group, limit, window)
            except Exception as error:  # noqa: BLE001 — fallback local só fora de produção
                event(
                    "rate_limit.shared_unavailable",
                    level=logging.WARNING,
                    error_type=type(error).__name__,
                )
                _require_shared_backend(shared)
                return local
        _require_shared_backend(shared)
        return local
    try:
        async with asyncio.timeout(settings.redis_timeout_seconds):
            return await Ratelimit(
                redis=redis,
                limiter=FixedWindow(max_requests=limit, window=window),
                prefix=f"followw:{settings.environment}:rate-limit:{group}",
            ).limit(identifier)
    except Exception as error:  # noqa: BLE001 — Redis é opcional.
        event(
            "rate_limit.unavailable",
            level=logging.WARNING,
            error_type=type(error).__name__,
        )
        _require_shared_backend(shared)
        return local


def _require_shared_backend(shared: bool) -> None:
    if shared and settings.environment == "production":
        raise HTTPException(
            status_code=503,
            detail="Limite compartilhado indisponível. Tente novamente em instantes.",
            headers={"Retry-After": "5", "Cache-Control": "no-store"},
        )


def reset_memory() -> None:
    """Zera as cotas em memória (testes)."""
    global _LAST_MEMORY_PRUNE
    _MEMORY.clear()
    _LAST_MEMORY_PRUNE = 0.0
    _LAST_PG_PRUNE.clear()


_NON_BURST_GROUPS = frozenset({"community_permits", "client_metrics", "migrate"})


def publish_quota(group: str, limit: int, window_seconds: int = 3600):
    """Cota de publicação por origem de rede, temporária e sem relação com conta ou aparelho.

    Substitui o limite "por aluno" que exigia um identificador estável: o IP só vive na janela da cota
    (memória/Redis, com expiração) e nunca é gravado junto de uma publicação.
    """

    register_quota(group, limit)
    # Rotas do mesmo grupo com limites diferentes (publicar e responder, por exemplo) contam à parte.
    counter = quota_key(group, limit)

    async def check(request: Request, db: DatabaseDep) -> None:
        if request.method == "OPTIONS":
            return
        hour, day, burst = await effective_quota(db, group, limit)
        scale = settings.publish_quota_multiplier * await network_quota_multiplier(db)
        bucket = _bucket(_client_host(request))
        if burst and group not in _NON_BURST_GROUPS:
            await limit_by("publish-min:all", bucket, burst * scale, 60)
        await limit_by(f"publish:{counter}", bucket, hour * scale, window_seconds)
        if day:
            await limit_by(f"publish-day:{counter}", bucket, day * scale, 86400)

    return Depends(check)


def memory_quota(group: str, limit: int, window_seconds: int = 3600):
    """Cota que nunca vai para o banco: nem o resumo do IP fica registrado.

    Vale por processo. Para rotas em que até a contagem persistida ajudaria a ligar pedidos.
    """

    async def check(request: Request) -> None:
        key = hmac.digest(
            derive_key("followw:rate-limit"),
            _bucket(_client_host(request)).encode(),
            "sha256",
        ).hex()
        result = _memory_limit(f"memory:{group}", key, limit, window_seconds)
        if not result.allowed:
            raise HTTPException(
                status_code=429,
                detail="Too many requests",
                headers=_retry_headers(result),
            )

    return Depends(check)


def _bucket(host: str) -> str:
    try:
        address = ip_address(host)
    except ValueError:
        return host
    # Um cliente IPv6 controla o /64 inteiro.
    if address.version == 6:
        return str(address.ipv4_mapped or ip_network(f"{address}/64", strict=False))
    return str(address)


def _is_trusted_proxy(host: str) -> bool:
    try:
        raw = ip_address(host)
        candidate = getattr(raw, "ipv4_mapped", None) or raw
    except ValueError:
        return False
    for entry in settings.trusted_proxies:
        try:
            net = ip_network(entry, strict=False)
        except ValueError:
            continue
        if candidate.version == net.version and candidate in net:
            return True
    return False


def _client_host(request: Request) -> str:
    peer = request.client.host if request.client else "unknown"
    host = peer
    # Só a Vercel sobrescreve este cabeçalho; fora dela, confie apenas nos proxies configurados.
    if os.environ.get("VERCEL") == "1":
        host = request.headers.get("x-vercel-forwarded-for", host).split(",")[0].strip()
    elif _is_trusted_proxy(peer) and (xff := request.headers.get("x-forwarded-for")):
        hops = [part.strip() for part in xff.split(",") if part.strip()]
        for hop in reversed(hops):
            try:
                parsed = ip_address(hop)
            except ValueError:
                continue
            normalized = str(getattr(parsed, "ipv4_mapped", None) or parsed)
            host = normalized
            if not _is_trusted_proxy(normalized):
                break

    secret = settings.rate_limit_secret_key
    forwarded = request.headers.get("x-followw-client")
    signature = request.headers.get("x-followw-client-signature")
    if not secret or not forwarded or not signature:
        return host

    expected = hmac.digest(
        secret.encode(), f"followw:rate-limit:{forwarded}".encode(), "sha256"
    ).hex()
    try:
        timestamp, _, address = forwarded.partition(":")
        if (
            hmac.compare_digest(signature.encode(), expected.encode())
            and abs(time() - int(timestamp)) <= 60
        ):
            host = str(ip_address(address))
    except ValueError, OverflowError:
        pass
    return host
