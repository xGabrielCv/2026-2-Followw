"""Proteções de rede ligadas pelo painel: listas de IP e públicas, só Brasil, armadilhas,
varredores, excesso de pedidos e senha errada repetida.

Nada de IP de visitante vai para o banco: um bloqueio automático guarda só o HMAC do endereço e
expira sozinho. Endereços do próprio computador e da rede interna nunca são bloqueados, e o painel
e a verificação de saúde ficam de fora para o administrador não se trancar do lado de fora.
"""

import asyncio
import hmac
import json
import logging
import re
import time
from bisect import bisect_right
from collections import Counter, deque
from datetime import UTC, datetime, timedelta
from ipaddress import IPv4Address, IPv6Address, ip_address, ip_network
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from starlette._utils import get_route_path
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from api.cookies import derive_key
from api.core.config import settings as app_settings
from api.db.context import apply_context, use_context
from api.db.main import async_session
from api.db.models import NetworkBan, SystemText
from api.logger import event
from api.rate_limit import _bucket, _client_host, limit_by
from api.resilience import SingleFlight

SETTINGS_KEY = "network_settings"
BRAZIL_KEY = "network_brazil_ranges"
LIST_PREFIX = "network_list_"
ListId = Literal["tor", "vpn", "datacenter", "drop"]
LISTS: dict[ListId, str] = {
    "tor": "Saídas da rede Tor",
    "vpn": "VPNs conhecidas",
    "datacenter": "Servidores de nuvem e VPS",
    "drop": "Redes criminosas (Spamhaus DROP)",
}
# Robôs de busca pedem estes sem que isso signifique ataque.
_HARMLESS = ("/favicon.ico", "/robots.txt", "/sitemap.xml")
_TTL = 15.0
Address = IPv4Address | IPv6Address


def is_exempt(path: str) -> bool:
    return path in {"/admin", "/health"} or path.startswith(("/admin/", "/health/"))


# Só caminhos que nenhuma parte do Followw usa; varredores automáticos os testam o tempo todo.
TRAPS = re.compile(
    r"^/(?:\.(?:env|git|aws|ssh|svn|htpasswd|DS_Store)(?:$|[/.])"
    r"|wp-(?:login\.php|admin|content|includes)|xmlrpc\.php|phpmyadmin|pma(?:$|/)"
    r"|vendor/phpunit|cgi-bin|actuator(?:$|/)|server-status|boaform|HNAP1)",
    re.IGNORECASE,
)
_SCANNERS = re.compile(
    r"sqlmap|nikto|nuclei|masscan|zgrab|wpscan|dirbuster|gobuster|ffuf|acunetix|nessus|openvas",
    re.IGNORECASE,
)
_INTERNAL = tuple(
    ip_network(net)
    for net in (
        "127.0.0.0/8",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "169.254.0.0/16",
        "::1/128",
        "fc00::/7",
        "fe80::/10",
    )
)
REASONS = {
    "lista": "Faixa bloqueada por você",
    "pais": "Fora do Brasil",
    "armadilha": "Caiu em uma armadilha",
    "varredor": "Ferramenta de varredura",
    "banido": "Bloqueio temporário ativo",
    "agente": "Programa recusado",
    "excesso": "Excesso de pedidos",
    "senha": "Senha errada repetida",
} | dict(LISTS)


class Honeypot(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool = False
    hits: int = Field(default=2, ge=1, le=50)
    window_minutes: int = Field(default=10, ge=1, le=1440)
    ban_hours: int = Field(default=24, ge=1, le=720)
    # Também conta pedidos a endereços da API que não existem.
    unknown_paths: bool = False
    custom_paths: list[str] = Field(default_factory=list, max_length=100)
    # Quem volta a cair fica o dobro do tempo, até 30 dias.
    progressive: bool = False

    @field_validator("custom_paths")
    @classmethod
    def paths(cls, value: list[str]) -> list[str]:
        cleaned = sorted({item.strip().lower() for item in value if item.strip()})
        if any(not re.fullmatch(r"/[a-z0-9._~/-]{2,80}", item) for item in cleaned):
            raise ValueError("Cada caminho começa com / e não tem espaços.")
        return cleaned


class Limit(BaseModel):
    """Um limite que bloqueia por um tempo quem passar dele."""

    model_config = ConfigDict(extra="forbid")
    enabled: bool = False
    amount: int = Field(ge=3, le=10_000)
    window_minutes: int = Field(ge=1, le=1440)
    ban_hours: int = Field(ge=1, le=720)
    progressive: bool = False


def _flood() -> Limit:
    return Limit(amount=600, window_minutes=1, ban_hours=1)


def _passwords() -> Limit:
    return Limit(amount=10, window_minutes=10, ban_hours=1)


class NetworkSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allow: list[str] = Field(default_factory=list, max_length=200)
    block: list[str] = Field(default_factory=list, max_length=500)
    brazil_only: bool = False
    block_without_list: bool = False
    # "observar" só registra o que seria barrado, para testar regras sem afetar ninguém.
    mode: Literal["bloquear", "observar"] = "bloquear"
    lists: dict[ListId, bool] = Field(default_factory=dict)
    block_scanners: bool = False
    block_empty_agent: bool = False
    blocked_agents: list[str] = Field(default_factory=list, max_length=50)
    flood: Limit = Field(default_factory=_flood)
    passwords: Limit = Field(default_factory=_passwords)
    honeypot: Honeypot = Field(default_factory=Honeypot)

    @field_validator("blocked_agents")
    @classmethod
    def agents(cls, value: list[str]) -> list[str]:
        cleaned = sorted({item.strip().lower() for item in value if item.strip()})
        # Um trecho curto demais barraria qualquer navegador.
        if any(not 4 <= len(item) <= 80 for item in cleaned) or any(
            item
            in "mozilla/5.0 applewebkit/537.36 (khtml, like gecko) chrome safari firefox"
            for item in cleaned
        ):
            raise ValueError("Use um trecho específico do nome do programa.")
        return cleaned

    @field_validator("allow", "block")
    @classmethod
    def networks(cls, value: list[str]) -> list[str]:
        cleaned = []
        for item in value:
            if not item.strip():
                continue
            try:
                network = ip_network(item.strip(), strict=False)
            except ValueError:
                raise ValueError(f"Endereço ou faixa inválida: {item}") from None
            # Uma faixa gigante por engano derrubaria o app para quase todo mundo.
            if network.prefixlen < (8 if network.version == 4 else 16):
                raise ValueError(f"Faixa grande demais: {item}")
            cleaned.append(str(network))
        return sorted(set(cleaned))


class Ranges:
    """Faixas de IP ordenadas e mescladas, com busca por bisseção."""

    def __init__(self, text: str = "") -> None:
        spans: dict[int, list[tuple[int, int]]] = {4: [], 6: []}
        total = 0
        for line in text.split():
            network = ip_network(line, strict=False)
            spans[network.version].append(
                (int(network.network_address), int(network.broadcast_address))
            )
            total += 1
        merged: dict[int, list[tuple[int, int]]] = {}
        for version, items in spans.items():
            acc: list[tuple[int, int]] = []
            for start, end in sorted(items):
                if acc and start <= acc[-1][1] + 1:
                    if end > acc[-1][1]:
                        acc[-1] = (acc[-1][0], end)
                else:
                    acc.append((start, end))
            merged[version] = acc
        self._spans = merged
        self._starts = {v: [a for a, _ in items] for v, items in self._spans.items()}
        self.size = total

    def __contains__(self, address: Address) -> bool:
        number = int(address)
        index = bisect_right(self._starts[address.version], number) - 1
        return index >= 0 and number <= self._spans[address.version][index][1]


class State:
    def __init__(
        self,
        settings: NetworkSettings | None = None,
        brazil: Ranges | None = None,
        bans: dict[str, float] | None = None,
        lists: dict[str, Ranges] | None = None,
    ) -> None:
        self.settings = settings or NetworkSettings()
        self.brazil = brazil or Ranges()
        self.bans = bans or {}
        self.lists = lists or {}
        self.allow = Ranges(" ".join(self.settings.allow))
        self.block = Ranges(" ".join(self.settings.block))


# Contagem desde que o processo subiu; nada identifica quem foi barrado.
blocked: Counter[str] = Counter()
recent: deque[tuple[datetime, str, bool]] = deque(maxlen=50)
_cache: tuple[float, State] = (0.0, State())
# faixas já lidas do banco, com a data de quando mudaram
_ranges: dict[str, tuple[object, Ranges]] = {}
_requests: dict[str, tuple[float, int]] = {}
_FLIGHT = SingleFlight()


def digest(address: Address) -> str:
    return hmac.digest(
        derive_key("followw:network-ban"), _bucket(str(address)).encode(), "sha256"
    ).hex()


def is_internal(address: Address) -> bool:
    return any(address in network for network in _INTERNAL)


def parse_address(host: str) -> Address | None:
    try:
        address = ip_address(host)
    except ValueError:
        return None
    return getattr(address, "ipv4_mapped", None) or address


def read_settings_value(value: str | None) -> NetworkSettings:
    # A implantação só define o ponto de partida: o que o painel salvar vale mais.
    default = NetworkSettings(
        brazil_only=app_settings.brazil_only,
        block_without_list=app_settings.brazil_only,
    )
    if not value:
        return default
    try:
        data = json.loads(value)
        if isinstance(data, dict):
            data.setdefault("brazil_only", app_settings.brazil_only)
            data.setdefault("block_without_list", app_settings.brazil_only)
        return NetworkSettings.model_validate(data)
    except ValueError:
        return default


async def _stored_ranges(session, key: str) -> Ranges:
    changed = await session.scalar(
        select(SystemText.updated_at).where(SystemText.key == key)
    )
    cached = _ranges.get(key)
    if cached is None or cached[0] != changed:
        text = await session.scalar(
            select(SystemText.value).where(SystemText.key == key)
        )
        parsed = await asyncio.to_thread(Ranges, text or "")
        cached = _ranges[key] = (changed, parsed)
    return cached[1]


async def _load() -> State:
    global _cache
    try:
        async with async_session() as session:
            row = await session.get(SystemText, SETTINGS_KEY)
            settings = read_settings_value(row.value if row else None)
            brazil = (
                await _stored_ranges(session, BRAZIL_KEY)
                if settings.brazil_only
                else Ranges()
            )
            lists = {
                name: await _stored_ranges(session, LIST_PREFIX + name)
                for name, on in settings.lists.items()
                if on
            }
            bans = {
                ban.digest: ban.expires_at.timestamp()
                for ban in await session.scalars(
                    select(NetworkBan)
                    .where(NetworkBan.expires_at > datetime.now(UTC))
                    .order_by(NetworkBan.expires_at.desc())
                    .limit(10_000)
                )
            }
        state = State(settings, brazil, bans, lists)
    except Exception as error:  # noqa: BLE001 — sem banco, o app não passa a barrar todo mundo
        event(
            "network.unavailable",
            level=logging.WARNING,
            error_type=type(error).__name__,
        )
        state = _cache[1]
    _cache = (time.monotonic() + _TTL, state)
    return state


async def current_state() -> State:
    expires, state = _cache
    if time.monotonic() < expires:
        return state
    return await _FLIGHT.run("network", _load)


def invalidate() -> None:
    global _cache
    _cache = (0.0, _cache[1])


def reset() -> None:
    global _cache
    _cache = (0.0, State())
    _ranges.clear()
    _requests.clear()
    blocked.clear()
    recent.clear()


def note(reason: str, observed: bool = False) -> None:
    blocked[reason] += 1
    recent.appendleft((datetime.now(UTC), reason, observed))


def verdict(state: State, address: Address) -> str | None:
    """Motivo para barrar este endereço, ou `None`."""
    if is_internal(address) or address in state.allow:
        return None
    if address in state.block:
        return "lista"
    if state.bans.get(digest(address), 0) > time.time():
        return "banido"
    if (
        state.settings.brazil_only
        and (state.brazil.size or state.settings.block_without_list)
        and address not in state.brazil
    ):
        return "pais"
    for name, ranges in state.lists.items():
        if address in ranges:
            return name
    return None


def agent_verdict(settings: NetworkSettings, agent: str) -> str | None:
    if settings.block_empty_agent and not agent.strip():
        return "agente"
    if settings.block_scanners and _SCANNERS.search(agent):
        return "varredor"
    lowered = agent.lower()
    if any(part in lowered for part in settings.blocked_agents):
        return "agente"
    return None


def is_trap(settings: NetworkSettings, path: str) -> bool:
    if TRAPS.match(path):
        return True
    lowered = path.lower().rstrip("/")
    return any(
        lowered == trap.rstrip("/") or lowered.startswith(trap.rstrip("/") + "/")
        for trap in settings.honeypot.custom_paths
    )


def _is_progressive(state: State, reason: str) -> bool:
    if reason == "armadilha":
        return state.settings.honeypot.progressive
    if reason == "excesso":
        return state.settings.flood.progressive
    if reason == "senha":
        return state.settings.passwords.progressive
    return False


async def ban(state: State, address: Address, reason: str, hours: int) -> None:
    key = digest(address)
    now = datetime.now(UTC)
    strikes = 1
    progressive = _is_progressive(state, reason)
    try:
        with use_context(scope="network_guard"):
            async with async_session.begin() as session:
                await apply_context(session)
                # Linhas vencidas ficam 30 dias só para contar reincidência.
                await session.execute(
                    delete(NetworkBan).where(
                        NetworkBan.expires_at <= now - timedelta(days=30)
                    )
                )
                previous = await session.get(NetworkBan, key, with_for_update=True)
                if previous is not None and previous.expires_at > now:
                    # Outro pedido, ou outro processo, já bloqueou: não é reincidência.
                    state.bans[key] = previous.expires_at.timestamp()
                    return
                if previous is not None:
                    strikes = previous.strikes + 1
                if progressive:
                    hours = min(720, hours * 2 ** min(strikes - 1, 10))
                expires = now + timedelta(hours=hours)
                state.bans[key] = expires.timestamp()
                values = {"expires_at": expires, "reason": reason, "strikes": strikes}
                statement = insert(NetworkBan).values(digest=key, **values)
                await session.execute(
                    statement.on_conflict_do_update(
                        index_elements=[NetworkBan.digest], set_=values
                    )
                )
    except Exception as error:  # noqa: BLE001 — o bloqueio em memória continua valendo
        state.bans[key] = (now + timedelta(hours=hours)).timestamp()
        event(
            "network.ban_failed",
            level=logging.WARNING,
            error_type=type(error).__name__,
        )


async def _over(group: str, address: Address, limit: int, minutes: int) -> bool:
    """Contagem compartilhada entre processos; `True` quando chega a `limit`."""
    if limit <= 1:
        return True
    try:
        await limit_by(group, _bucket(str(address)), limit - 1, minutes * 60)
    except HTTPException as error:
        return error.status_code == 429
    return False


def _flooding(limit: Limit, address: Address) -> bool:
    # Na memória do processo: contar no banco a cada pedido pesaria demais.
    now = time.monotonic()
    window = limit.window_minutes * 60
    if len(_requests) > 20_000:
        expired = [k for k, (started, _) in _requests.items() if now - started > window]
        for k in expired:
            del _requests[k]
        if len(_requests) > 20_000:
            oldest = sorted(_requests.items(), key=lambda item: item[1][0])[:5_000]
            for k, _ in oldest:
                del _requests[k]
    key = _bucket(str(address))
    started, count = _requests.get(key, (now, 0))
    if now - started > window:
        started, count = now, 0
    _requests[key] = (started, count + 1)
    return count + 1 > limit.amount


def _matched(scope: Scope) -> bool:
    # Routers incluídos no FastAPI guardam a rota encontrada neste contexto.
    return bool(
        scope.get("fastapi", {}).get("effective_route_context") or scope.get("route")
    )


def _refuse(status: int = 403) -> JSONResponse:
    detail = "Not Found" if status == 404 else "Acesso bloqueado nesta rede."
    return JSONResponse(
        {"detail": detail}, status_code=status, headers={"Cache-Control": "no-store"}
    )


class NetworkGuardMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = get_route_path(scope)
        if is_exempt(path):
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        address = parse_address(_client_host(request))
        if address is None or is_internal(address):
            await self.app(scope, receive, send)
            return
        state = await current_state()
        settings = state.settings
        if address in state.allow:
            await self.app(scope, receive, send)
            return
        observing = settings.mode == "observar"
        reason = verdict(state, address) or agent_verdict(
            settings, request.headers.get("user-agent", "")
        )
        if (
            reason is None
            and settings.flood.enabled
            and _flooding(settings.flood, address)
        ):
            reason = "excesso"
            if not observing:
                await ban(state, address, reason, settings.flood.ban_hours)
        if reason:
            note(reason, observing)
            if not observing:
                await _refuse()(scope, receive, send)
                return

        trap = settings.honeypot
        # Um site de terceiros não consegue fazer o visitante ser bloqueado embutindo um endereço.
        origin = request.headers.get("sec-fetch-site", "")
        foreign = origin in {"cross-site", "same-site"}
        if trap.enabled and is_trap(settings, path):
            if not foreign:
                await self._trapped(state, address, observing)
            if not observing:
                await _refuse(404)(scope, receive, send)
                return

        status = 0

        async def capture(message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        await self.app(scope, receive, capture)
        if (
            trap.enabled
            and trap.unknown_paths
            and status == 404
            and not _matched(scope)
            and not foreign
            # o próprio app errando um endereço não é ataque
            and origin != "same-origin"
            and path not in _HARMLESS
        ):
            await self._trapped(state, address, observing)
        passwords = settings.passwords
        if (
            passwords.enabled
            and status == 401
            and path == "/auth/sigaa"
            and scope["method"] == "POST"
            and await _over(
                "badpassword", address, passwords.amount, passwords.window_minutes
            )
        ):
            note("senha", observing)
            if not observing:
                await ban(state, address, "senha", passwords.ban_hours)

    async def _trapped(self, state: State, address: Address, observing: bool) -> None:
        trap = state.settings.honeypot
        if not await _over("trap", address, trap.hits, trap.window_minutes):
            return
        note("armadilha", observing)
        if not observing:
            await ban(state, address, "armadilha", trap.ban_hours)
