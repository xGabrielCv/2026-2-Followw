"""Aba "Rede": proteções de acesso ligadas e desligadas pelo painel."""

import asyncio
import json
from datetime import UTC, datetime
from ipaddress import IPv4Address, ip_address, ip_network, summarize_address_range
from urllib.parse import urljoin, urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api import network_guard as guard
from api.db.main import DatabaseDep
from api.db.models import NetworkBan, SystemText
from api.http_pool import shared_ssl_context
from api.modules.admin import auth
from api.modules.admin.service import log
from api.rate_limit import _client_host

router = APIRouter(dependencies=[auth.require_permission("configure")])

# Registro público de endereços da América Latina; o bloco do Brasil é delegado pelo NIC.br.
SOURCE = "https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-latest"
_X4B = "https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output"
# Endereços fixos: o painel escolhe a lista, nunca a URL.
LIST_SOURCES: dict[guard.ListId, tuple[str, ...]] = {
    "tor": ("https://check.torproject.org/torbulkexitlist",),
    "vpn": (f"{_X4B}/vpn/ipv4.txt",),
    "datacenter": (f"{_X4B}/datacenter/ipv4.txt",),
    "drop": (
        "https://www.spamhaus.org/drop/drop_v4.json",
        "https://www.spamhaus.org/drop/drop_v6.json",
    ),
}
CREDITS: dict[guard.ListId, str] = {
    "tor": "Tor Project",
    "vpn": "X4BNet/lists_vpn (MIT)",
    "datacenter": "X4BNet/lists_vpn (MIT)",
    "drop": "© The Spamhaus Project",
}
_MAX_BYTES = 30 * 1024 * 1024
# Menos que isto é arquivo truncado: ligar o bloqueio com ele barraria brasileiros.
MIN_RANGES = 1000
MIN_LIST: dict[guard.ListId, int] = {
    "tor": 100,
    "vpn": 100,
    "datacenter": 1000,
    "drop": 100,
}


class Ban(BaseModel):
    id: str
    reason: str
    expires_at: datetime


class Brazil(BaseModel):
    ranges: int
    updated_at: datetime | None


class PublicList(BaseModel):
    id: guard.ListId
    label: str
    credit: str
    ranges: int
    updated_at: datetime | None


class Event(BaseModel):
    at: datetime
    reason: str
    observed: bool


class Simulation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    address: str = Field(max_length=64)
    path: str = Field(default="/", max_length=200)
    agent: str = Field(default="Mozilla/5.0", max_length=300)


class SimulationResult(BaseModel):
    blocked: bool
    reason: str


class Access(BaseModel):
    """Como o servidor enxerga quem está usando o painel agora; nada disto é gravado."""

    kind: str
    address: str | None


class NetworkView(BaseModel):
    settings: guard.NetworkSettings
    brazil: Brazil
    bans: list[Ban]
    blocked: dict[str, int]
    recent: list[Event]
    lists: list[PublicList]
    you: Access


def parse_brazil(text: str) -> list[str]:
    ranges: list[str] = []
    for line in text.splitlines():
        parts = line.split("|")
        if len(parts) < 7 or parts[1] != "BR":
            continue
        try:
            if parts[2] == "ipv4":
                first = IPv4Address(parts[3])
                last = first + int(parts[4]) - 1
                ranges += [str(n) for n in summarize_address_range(first, last)]
            elif parts[2] == "ipv6":
                ranges.append(str(ip_network(f"{parts[3]}/{parts[4]}")))
        except ValueError:
            continue
    return ranges


def parse_list(text: str) -> list[str]:
    """Um endereço ou faixa por linha, ou o JSON por linha do DROP (`cidr`)."""
    ranges: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line[0] in "#;":
            continue
        try:
            if line[0] == "{":
                line = str(json.loads(line).get("cidr", ""))
            network = ip_network(line, strict=False)
        except ValueError:
            continue
        # Uma faixa enorme numa lista de terceiros não pode derrubar o app.
        if network.prefixlen >= (8 if network.version == 4 else 16):
            ranges.append(str(network))
    return ranges


def _safe_redirect(target: str) -> str:
    try:
        parts = urlsplit(target)
        host = parts.hostname or ""
    except ValueError:
        raise HTTPException(
            502, "Redirecionamento inválido na origem da lista."
        ) from None
    if parts.scheme != "https" or not host or parts.username is not None:
        raise HTTPException(502, "Redirecionamento inválido na origem da lista.")
    try:
        addr = ip_address(host)
    except ValueError:
        if host == "localhost" or host.endswith(".local"):
            raise HTTPException(
                502, "Redirecionamento inválido na origem da lista."
            ) from None
    else:
        if (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_reserved
        ):
            raise HTTPException(
                502, "Redirecionamento inválido na origem da lista."
            ) from None
    return target


async def download(url: str) -> str:
    current = url
    try:
        async with httpx.AsyncClient(
            timeout=60, follow_redirects=False, verify=shared_ssl_context()
        ) as client:
            for _ in range(4):
                async with client.stream("GET", current) as response:
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise HTTPException(
                                502, "Redirecionamento incompleto na origem da lista."
                            )
                        current = _safe_redirect(urljoin(current, location))
                        continue
                    response.raise_for_status()
                    data = bytearray()
                    async for chunk in response.aiter_bytes():
                        data += chunk
                        if len(data) > _MAX_BYTES:
                            raise HTTPException(
                                502, "A lista baixada veio grande demais."
                            )
                    return data.decode("ascii", errors="ignore")
            raise HTTPException(502, "Muitos redirecionamentos na origem da lista.")
    except httpx.HTTPError:
        raise HTTPException(
            502, "Não foi possível baixar a lista agora. Tente de novo mais tarde."
        ) from None


async def download_registry() -> str:
    return await download(SOURCE)


async def _saved_ranges(
    session: AsyncSession, key: str
) -> tuple[guard.Ranges, datetime | None]:
    row = await session.get(SystemText, key)
    if row is None:
        return guard.Ranges(), None
    parsed = await asyncio.to_thread(guard.Ranges, row.value)
    return parsed, row.updated_at


async def _state(session: AsyncSession, settings: guard.NetworkSettings) -> guard.State:
    """As regras como valeriam agora, para conferir antes de salvar e para simular."""
    brazil, _ = await _saved_ranges(session, guard.BRAZIL_KEY)
    lists = {
        name: (await _saved_ranges(session, guard.LIST_PREFIX + name))[0]
        for name, on in settings.lists.items()
        if on
    }
    bans = {
        ban.digest: ban.expires_at.timestamp()
        for ban in await session.scalars(
            select(NetworkBan).where(NetworkBan.expires_at > datetime.now(UTC))
        )
    }
    return guard.State(settings, brazil, bans, lists)


def _access(request: Request, state: guard.State) -> Access:
    address = guard.parse_address(_client_host(request))
    if address is None:
        return Access(kind="desconhecido", address=None)
    if guard.is_internal(address):
        kind = "local"
    elif not state.brazil.size:
        kind = "sem lista"
    else:
        kind = "brasil" if address in state.brazil else "fora"
    return Access(kind=kind, address=str(address))


async def _view(request: Request, session: AsyncSession) -> NetworkView:
    row = await session.get(SystemText, guard.SETTINGS_KEY)
    settings = guard.read_settings_value(row.value if row else None)
    brazil, updated = await _saved_ranges(session, guard.BRAZIL_KEY)
    lists = []
    for name, label in guard.LISTS.items():
        ranges, when = await _saved_ranges(session, guard.LIST_PREFIX + name)
        lists.append(
            PublicList(
                id=name,
                label=label,
                credit=CREDITS[name],
                ranges=ranges.size,
                updated_at=when,
            )
        )
    bans = await session.scalars(
        select(NetworkBan)
        .where(NetworkBan.expires_at > datetime.now(UTC))
        .order_by(NetworkBan.expires_at.desc())
        .limit(200)
    )
    return NetworkView(
        settings=settings,
        brazil=Brazil(ranges=brazil.size, updated_at=updated),
        bans=[
            Ban(
                id=ban.digest[:16],
                reason=guard.REASONS.get(ban.reason, ban.reason),
                expires_at=ban.expires_at,
            )
            for ban in bans
        ],
        blocked={guard.REASONS[k]: v for k, v in guard.blocked.items()},
        recent=[
            Event(at=at, reason=guard.REASONS[reason], observed=observed)
            for at, reason, observed in guard.recent
        ],
        lists=lists,
        you=_access(request, guard.State(settings, brazil)),
    )


async def save(session: AsyncSession, key: str, value: str) -> None:
    row = await session.get(SystemText, key)
    if row is None:
        session.add(SystemText(key=key, value=value))
    else:
        row.value = value
        row.updated_at = datetime.now(UTC)


@router.get("")
async def get_network(request: Request, db: DatabaseDep) -> NetworkView:
    async def read(session: AsyncSession) -> NetworkView:
        return await _view(request, session)

    return await db.read(read)


@router.put("/settings")
async def put_network(
    body: guard.NetworkSettings, request: Request, db: DatabaseDep
) -> NetworkView:
    address = guard.parse_address(_client_host(request))

    async def write(session: AsyncSession) -> NetworkView:
        state = await _state(session, body)
        if body.brazil_only and not state.brazil.size:
            raise HTTPException(
                409, "Baixe a lista do Brasil antes de ligar este bloqueio."
            )
        if empty := [guard.LISTS[k] for k, v in state.lists.items() if not v.size]:
            raise HTTPException(409, f"Baixe antes a lista: {', '.join(empty)}.")
        state.bans = {}
        if (
            body.mode == "bloquear"
            and address is not None
            and (
                guard.verdict(state, address)
                or address not in state.allow
                and not guard.is_internal(address)
                and guard.agent_verdict(body, request.headers.get("user-agent", ""))
            )
        ):
            raise HTTPException(
                409,
                "Estas regras bloqueariam o seu próprio acesso ao aplicativo. Libere o seu endereço antes.",
            )
        await save(session, guard.SETTINGS_KEY, body.model_dump_json())
        # Sem endereços na auditoria: só o que está ligado e quantas regras existem.
        await log(
            session,
            "network.settings",
            detail=(
                f"modo: {body.mode}; só Brasil: {body.brazil_only}; "
                f"listas: {sum(body.lists.values())}; armadilhas: {body.honeypot.enabled}; "
                f"varredores: {body.block_scanners}; excesso: {body.flood.enabled}; "
                f"senhas: {body.passwords.enabled}; bloqueadas: {len(body.block)}; "
                f"liberadas: {len(body.allow)}"
            ),
            actor=request.state.admin,
        )
        await session.flush()
        return await _view(request, session)

    result = await db.write(write)
    guard.invalidate()
    return result


async def _store_ranges(
    request: Request,
    db: DatabaseDep,
    key: str,
    ranges: list[str],
    detail: str,
    action: str = "network.brazil",
) -> NetworkView:
    async def write(session: AsyncSession) -> NetworkView:
        await save(session, key, "\n".join(ranges))
        await log(
            session,
            action,
            detail=f"{detail}: {len(ranges)} faixas",
            actor=request.state.admin,
        )
        await session.flush()
        return await _view(request, session)

    result = await db.write(write)
    guard.invalidate()
    return result


def complete(ranges: list[str], minimum: int) -> None:
    if len(ranges) < minimum:
        raise HTTPException(
            502, "A lista baixada veio incompleta; a anterior foi mantida."
        )


@router.post("/brazil")
async def update_brazil(request: Request, db: DatabaseDep) -> NetworkView:
    ranges = await asyncio.to_thread(parse_brazil, await download_registry())
    complete(ranges, MIN_RANGES)
    return await _store_ranges(
        request, db, guard.BRAZIL_KEY, ranges, "Brasil", "network.brazil"
    )


@router.post("/lists/{name}")
async def update_list(
    name: guard.ListId, request: Request, db: DatabaseDep
) -> NetworkView:
    ranges: list[str] = []
    for url in LIST_SOURCES[name]:
        ranges += await asyncio.to_thread(parse_list, await download(url))
    complete(ranges, MIN_LIST[name])
    return await _store_ranges(
        request,
        db,
        guard.LIST_PREFIX + name,
        ranges,
        guard.LISTS[name],
        "network.list",
    )


@router.post("/test")
async def simulate(body: Simulation, db: DatabaseDep) -> SimulationResult:
    """O que as regras salvas fariam com este pedido; nada é contado nem gravado."""
    address = guard.parse_address(body.address.strip())
    if address is None:
        raise HTTPException(422, "Digite um endereço de IP válido.")

    async def read(session: AsyncSession) -> SimulationResult:
        row = await session.get(SystemText, guard.SETTINGS_KEY)
        state = await _state(
            session, guard.read_settings_value(row.value if row else None)
        )
        if guard.is_internal(address):
            return SimulationResult(
                blocked=False, reason="Rede interna: nunca é bloqueada."
            )
        if guard.is_exempt(body.path):
            return SimulationResult(
                blocked=False,
                reason="O painel e a verificação de saúde nunca são bloqueados.",
            )
        if address in state.allow:
            return SimulationResult(
                blocked=False, reason="Está na lista de sempre liberados."
            )
        observing = state.settings.mode == "observar"
        reason = guard.verdict(state, address) or guard.agent_verdict(
            state.settings, body.agent
        )
        if reason:
            suffix = " (só registrado, pois o modo é observar)" if observing else ""
            return SimulationResult(
                blocked=not observing, reason=guard.REASONS[reason] + suffix
            )
        trap = state.settings.honeypot
        if trap.enabled and guard.is_trap(state.settings, body.path):
            return SimulationResult(
                blocked=not observing,
                reason=f"É uma armadilha: na {trap.hits}ª vez o endereço é bloqueado por {trap.ban_hours} h.",
            )
        return SimulationResult(blocked=False, reason="Passaria normalmente.")

    return await db.read(read)


@router.delete("/bans")
async def clear_bans(
    request: Request, db: DatabaseDep, id: str | None = None
) -> dict[str, int]:
    async def write(session: AsyncSession) -> int:
        statement = delete(NetworkBan)
        if id:
            statement = statement.where(func.left(NetworkBan.digest, 16) == id)
        removed = (await session.execute(statement)).rowcount
        await log(
            session,
            "network.unban",
            detail=f"{removed} liberado(s)",
            actor=request.state.admin,
        )
        return removed

    removed = await db.write(write)
    guard.invalidate()
    return {"removed": removed}
