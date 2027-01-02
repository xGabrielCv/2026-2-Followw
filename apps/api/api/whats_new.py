"""O aviso "O que há de novo": texto da última release do GitHub ou escrito pelo administrador.

A release é consultada no máximo uma vez por dia (o servidor pede uma URL fixa do GitHub, sem enviar
nada de ninguém) e guardada num arquivo público, como os horários do circular.
"""

import asyncio
import hashlib
import os
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.campus_transport import snapshot_path
from api.db.models import SystemText
from api.db.texts import read_text

KEY = "whats_new"
DEFAULT_REPO = "xGabrielCv/2026-2-Followw"
REPO_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}/[A-Za-z0-9_.-]{1,100}$"
CHECK_EVERY = timedelta(hours=24)
RETRY_AFTER_ERROR = timedelta(hours=1)
MAX_BODY = 8000
MAX_DOWNLOAD = 512 * 1024

Display = Literal["off", "normal", "forced", "test"]
Source = Literal["release", "manual"]


class WhatsNewConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    # off: nenhum pop-up; normal: o aluno escolhe "Continuar" ou "Não mostrar de novo";
    # forced: aparece em toda abertura do site, só com "Continuar";
    # test: aparece em toda abertura com os dois botões, mas "Não mostrar" não grava nada.
    display: Display = "normal"
    source: Source = "release"
    repo: str = Field(default=DEFAULT_REPO, pattern=REPO_PATTERN)
    version: str = Field(default="", max_length=40)
    title: str = Field(default="", max_length=120)
    body: str = Field(default="", max_length=MAX_BODY)


class Release(BaseModel):
    tag: str = Field(max_length=80)
    name: str = Field(default="", max_length=160)
    body: str = Field(default="", max_length=MAX_BODY)
    url: str = ""
    published_at: str | None = None


class ReleaseCache(BaseModel):
    checked_at: datetime
    repo: str
    error: str | None = None
    release: Release | None = None


class PublicWhatsNew(BaseModel):
    """O que o app mostra: a chave muda a cada versão ou texto novo, e o aluno vê de novo."""

    display: Display
    key: str
    version: str
    title: str
    body: str
    url: str | None = None
    published_at: str | None = None


def cache_path() -> Path:
    return snapshot_path().parent / "whats-new.json"


def read_cache() -> ReleaseCache | None:
    try:
        return ReleaseCache.model_validate_json(cache_path().read_bytes())
    except OSError, ValueError:
        return None


def write_cache(cache: ReleaseCache) -> None:
    path = cache_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        tmp = Path(output.name)
    try:
        tmp.write_text(cache.model_dump_json(), encoding="utf-8")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


async def read_config(session: AsyncSession) -> WhatsNewConfig:
    raw = await read_text(session, KEY)
    if raw is None:
        return WhatsNewConfig()
    try:
        return WhatsNewConfig.model_validate_json(raw)
    except ValidationError:
        return WhatsNewConfig()


async def save_config(session: AsyncSession, value: WhatsNewConfig) -> WhatsNewConfig:
    row = await session.get(SystemText, KEY)
    if row is None:
        session.add(SystemText(key=KEY, value=value.model_dump_json()))
    else:
        row.value = value.model_dump_json()
    return value


async def fetch_release(repo: str) -> ReleaseCache:
    """Pede a última release publicada (sem rascunhos nem pré-lançamentos)."""
    now = datetime.now(UTC)
    try:
        async with (
            asyncio.timeout(20),
            httpx.AsyncClient(
                timeout=15,
                headers={
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "followw-whats-new",
                },
            ) as client,
        ):
            response = await client.get(
                f"https://api.github.com/repos/{repo}/releases/latest"
            )
        if response.status_code == 404:
            return ReleaseCache(checked_at=now, repo=repo)
        response.raise_for_status()
        if len(response.content) > MAX_DOWNLOAD:
            raise ValueError("Resposta grande demais.")
        data = response.json()
        if not isinstance(data, dict):
            raise TypeError("Resposta inválida.")
        url = str(data.get("html_url") or "")
        if url and not url.startswith("https://github.com/"):
            url = ""
        release = Release(
            tag=str(data.get("tag_name") or "")[:80],
            name=str(data.get("name") or "")[:160],
            body=str(data.get("body") or "")[:MAX_BODY],
            url=url,
            published_at=data.get("published_at"),
        )
        if not release.tag:
            raise ValueError("Release sem versão.")
        return ReleaseCache(checked_at=now, repo=repo, release=release)
    except (
        httpx.HTTPError,
        OSError,
        TimeoutError,
        TypeError,
        ValueError,
        ValidationError,
    ):
        prev = read_cache()
        return ReleaseCache(
            checked_at=now,
            repo=repo,
            error="Não foi possível consultar o GitHub agora.",
            release=(prev.release if prev and prev.repo == repo else None),
        )


def is_stale(cache: ReleaseCache | None, repo: str, now: datetime) -> bool:
    if cache is None or cache.repo != repo:
        return True
    wait = RETRY_AFTER_ERROR if cache.error else CHECK_EVERY
    return now - cache.checked_at >= wait


_refreshing: asyncio.Task[None] | None = None


async def refresh(repo: str) -> ReleaseCache:
    cache = await fetch_release(repo)
    await asyncio.to_thread(write_cache, cache)
    return cache


def refresh_in_background(config: WhatsNewConfig) -> None:
    """Uma consulta por dia, sem segurar o pedido de quem abriu o app."""
    global _refreshing
    if config.source != "release" or config.display == "off":
        return
    if _refreshing is not None and not _refreshing.done():
        return
    if not is_stale(read_cache(), config.repo, datetime.now(UTC)):
        return
    _refreshing = asyncio.create_task(refresh(config.repo))
    _refreshing.add_done_callback(
        lambda task: None if task.cancelled() else task.exception()
    )


def _key(*parts: str) -> str:
    return hashlib.sha256("\0".join(parts).encode()).hexdigest()[:16]


def public(config: WhatsNewConfig) -> PublicWhatsNew | None:
    if config.source == "manual":
        if not config.body:
            return None
        version = config.version
        return PublicWhatsNew(
            display=config.display,
            key=_key("manual", version, config.title, config.body),
            version=version,
            title=config.title or "O que há de novo",
            body=config.body,
        )
    cache = read_cache()
    release = cache.release if cache and cache.repo == config.repo else None
    if release is None:
        return None
    return PublicWhatsNew(
        display=config.display,
        key=_key("release", release.tag, release.published_at or "", release.body),
        version=release.tag,
        title=release.name or "O que há de novo",
        body=release.body or "Esta versão não traz notas.",
        url=release.url or None,
        published_at=release.published_at,
    )


TEST_TEXT = WhatsNewConfig(
    display="normal",
    source="manual",
    version="v0.0.1-teste",
    title="Texto de teste",
    body=(
        "## O que há de novo\n\n"
        "Este é um **texto de teste** do aviso de novidades.\n\n"
        "- Avaliações de professores com mais critérios\n"
        "- Aviso quando um dado pessoal é identificado\n"
        "- Nova aba de proteção de rede no painel\n\n"
        "Você pode apagar este texto pelo painel do administrador."
    ),
)
