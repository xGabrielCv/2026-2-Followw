"""Verificação automática dos links do app: só endereços públicos configurados pelo painel.

Não envia nenhum dado de usuário: é uma requisição HEAD/GET anônima a cada link, uma vez por dia.
O resultado fica num arquivo local; um link só conta como quebrado depois de duas falhas seguidas,
para uma instabilidade passageira do site de destino não gerar falso alarme.
"""

import asyncio
import ipaddress
import json
import socket
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx

from api.core.config import settings
from api.db.main import Database, async_session
from api.flags import TEXTS, flags, texts
from api.logger import event

RESULT_FILE = (
    Path(settings.state_dir)
    if settings.state_dir
    else Path(__file__).resolve().parents[3] / ".local/data"
) / "link_health.json"
CONCURRENCY = 4
TIMEOUT = 12.0
FAILURES_TO_BREAK = 2
RETRY_OFFLINE_SECONDS = 3600
USER_AGENT = "FollowwLinkCheck/1.0 (+verificacao automatica de links publicos)"
# Alguns sites oficiais (ex.: Portal da Transparência) recusam qualquer cliente que não pareça um
# navegador com 405/403. Antes de dizer "sem confirmação", tenta uma vez com cabeçalhos comuns.
BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9",
}

Status = Literal["ok", "incerto", "falha", "quebrado"]


def safe_public_url(url: str) -> bool:
    """Só https para nome de domínio público: nunca IP, localhost ou rede interna."""
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").rstrip(".").lower()
        port = parts.port
    except ValueError:
        return False
    if port not in (None, 443):
        return False
    if parts.scheme != "https" or not host or parts.username or parts.password:
        return False
    if host == "localhost" or host.endswith((".local", ".internal", ".localhost")):
        return False
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return "." in host
    return False


def classify(code: int | None) -> Status:
    """2xx/3xx ok; 401/403/429 costumam ser bloqueio a robôs (incerto); 404/410 e 5xx são falha."""
    if code is None:
        return "falha"
    if code < 400:
        return "ok"
    if code in {401, 403, 405, 406, 429, 999}:
        return "incerto"
    return "falha"


def is_private_address(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return True
    return not ip.is_global


async def guard_request(request: httpx.Request) -> None:
    """Vale também para cada redirecionamento: nunca segue para rede interna ou fora de https."""
    url = str(request.url)
    if not safe_public_url(url):
        raise httpx.UnsupportedProtocol("destino nao permitido")
    host = request.url.host
    infos = await asyncio.get_running_loop().getaddrinfo(
        host, request.url.port or 443, type=socket.SOCK_STREAM
    )
    if not infos or any(is_private_address(str(info[4][0])) for info in infos):
        raise httpx.UnsupportedProtocol("destino nao permitido")


async def check_url(client: httpx.AsyncClient, url: str) -> tuple[Status, int | None]:
    code: int | None = None
    try:
        response = await client.head(url)
        code = response.status_code
        if code in {403, 405, 406, 501}:
            async with client.stream("GET", url) as response:
                code = response.status_code
        if classify(code) == "incerto":
            # a barreira costuma ser o cliente, não o link: uma segunda chance, só os cabeçalhos
            async with client.stream("GET", url, headers=BROWSER_HEADERS) as response:
                code = response.status_code
    except httpx.HTTPError, OSError:
        return "falha", None
    return classify(code), code


def read_results() -> dict[str, Any]:
    try:
        data = json.loads(RESULT_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except OSError, ValueError:
        return {}


def merge_result(
    previous: dict[str, Any] | None, status: Status, code: int | None, now: str
) -> dict[str, Any]:
    """Falhas consecutivas viram "quebrado"; qualquer resposta boa ou incerta zera a contagem."""
    failures = (previous or {}).get("failures", 0) + 1 if status == "falha" else 0
    final: Status = "quebrado" if failures >= FAILURES_TO_BREAK else status
    return {
        "status": final,
        "code": code,
        "failures": failures,
        "checked_at": now,
        "since": (previous or {}).get("since", now)
        if (previous or {}).get("status") == final
        else now,
    }


def summarize(data: dict[str, Any], *, enabled: bool | None = None) -> dict[str, Any]:
    items = data.get("items") or {}
    broken = [
        {
            "key": key,
            "label": TEXTS[key][0] if key in TEXTS else key,
            "url": value.get("url"),
            **{k: value.get(k) for k in ("status", "code", "since", "checked_at")},
        }
        for key, value in items.items()
        if value.get("status") == "quebrado"
    ]

    def listed(status: str) -> list[dict[str, Any]]:
        return sorted(
            (
                {
                    "key": key,
                    "label": TEXTS[key][0] if key in TEXTS else key,
                    "url": value.get("url"),
                    **{
                        k: value.get(k)
                        for k in ("status", "code", "since", "checked_at")
                    },
                }
                for key, value in items.items()
                if value.get("status") == status
            ),
            key=lambda item: item["label"],
        )

    uncertain_items = listed("incerto")
    return {
        "checked_at": data.get("checked_at"),
        "total": len(items),
        "broken": broken,
        "uncertain": len(uncertain_items),
        "uncertain_items": uncertain_items,
        "ok_items": listed("ok"),
        "offline_at": data.get("offline_at"),
        "enabled": data.get("enabled", True) if enabled is None else enabled,
    }


async def effective_links(db: Database) -> dict[str, str]:
    values = await db.read(texts)
    return {
        key: value
        for key, value in values.items()
        if key in TEXTS and value and safe_public_url(value)
    }


def write_results(data: dict[str, Any]) -> None:
    RESULT_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = RESULT_FILE.with_name(f".{RESULT_FILE.name}.{uuid.uuid4().hex}.tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    temporary.replace(RESULT_FILE)


async def run_check(db: Database) -> dict[str, Any]:
    links = await effective_links(db)
    before = read_results()
    previous = before.get("items") or {}
    now = datetime.now(UTC).isoformat(timespec="seconds")
    gate = asyncio.Semaphore(CONCURRENCY)
    items: dict[str, Any] = {}
    async with httpx.AsyncClient(
        follow_redirects=True,
        timeout=TIMEOUT,
        headers={"User-Agent": USER_AGENT},
        max_redirects=5,
        event_hooks={"request": [guard_request]},
    ) as client:

        async def one(key: str, url: str) -> None:
            async with gate:
                status, code = await check_url(client, url)
            old = previous.get(key)
            if old and old.get("url") != url:
                old = None  # o link mudou: recomeça a contagem
            items[key] = {**merge_result(old, status, code, now), "url": url}

        await asyncio.gather(*(one(key, url) for key, url in links.items()))
    if len({httpx.URL(url).host for url in links.values()}) > 1 and all(
        item["code"] is None for item in items.values()
    ):
        # nenhum site respondeu: quem está sem internet é o servidor, e nenhum link leva a culpa
        data = {**before, "offline_at": now}
        write_results(data)
        event("link_health.offline", total=len(items))
        return data
    data = {"checked_at": now, "items": items}
    write_results(data)
    broken = sum(1 for v in items.values() if v["status"] == "quebrado")
    event("link_health.checked", total=len(items), broken=broken)
    return data


def is_due(now: datetime | None = None) -> bool:
    """Evita que múltiplos workers refaçam a rodada diária logo após outro concluir."""
    raw = read_results().get("checked_at")
    if not raw:
        return True
    try:
        last = datetime.fromisoformat(str(raw))
    except ValueError, TypeError:
        return True
    elapsed = ((now or datetime.now(UTC)) - last).total_seconds()
    return elapsed >= settings.link_check_interval_hours * 3600 * 0.8


async def link_check_loop() -> None:
    db = Database(async_session)
    await asyncio.sleep(120)  # deixa o servidor subir antes da primeira rodada
    while True:
        wait = settings.link_check_interval_hours * 3600
        try:
            if (await db.read(flags)).get("link_check", True) and is_due():
                data = await run_check(db)
                if data.get("offline_at"):
                    wait = RETRY_OFFLINE_SECONDS
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            event("link_health.failed", error_type=type(error).__name__)
        await asyncio.sleep(wait)
