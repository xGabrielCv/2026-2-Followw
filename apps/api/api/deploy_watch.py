"""Acompanhamento da publicação: o que está no ar na VPS e o que há de novo no GitHub.

Só informação. Nada aqui publica, reinicia ou mexe na máquina: o painel lê, somente leitura, o que o
`deploy/update.sh` registra (último resultado, histórico e o commit no ar) e, de tempos em tempos,
pergunta ao GitHub, de forma anônima e pública, qual é o commit mais novo do ramo e o que mudou desde o
que está no ar. Nenhum dado de usuário sai do servidor nessa conversa: são só duas consultas GET a
api.github.com sobre um repositório público.
"""

import asyncio
import json
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.core.config import settings
from api.db.main import Database, async_session
from api.db.models import SystemText
from api.logger import event

KEY = "deploy_watch"
GITHUB_API = "https://api.github.com"
USER_AGENT = "FollowwDeployWatch/1.0 (+acompanhamento da publicacao; somente leitura)"
TIMEOUT = 15.0
MAX_COMMITS = 30
HISTORY_LIMIT = 30
_REPO = r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$"
_BRANCH = r"^[A-Za-z0-9._/-]{1,80}$"
_SHA = re.compile(r"^[0-9a-f]{40}$")
# Tabelas, atualizações e políticas do banco: a mesma regra de SCHEMA_FILES em deploy/lib.sh.
_SCHEMA_FILE = re.compile(
    r"apps/api/api/(db/(updates|models|security|community_security)|modules/[^/]+/models)\.py"
)
GITHUB_FILE_LIMIT = 300
RESULT_FILE = (
    Path(settings.state_dir)
    if settings.state_dir
    else Path(__file__).resolve().parents[3] / ".local/data"
) / "deploy_watch.json"
STATE_VALUES = {"em_andamento", "sucesso", "falhou", "voltou"}

Verdict = Literal[
    "em_dia", "atrasado", "adiantado", "divergente", "sem_registro", "erro", "desligado"
]


class DeployWatchConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    # repositório público de onde vem o código publicado (dono/nome) e o ramo acompanhado
    repo: str = Field(default="xGabrielCv/2026-2-Followw", pattern=_REPO)
    branch: str = Field(default="main", pattern=_BRANCH)
    interval_minutes: int = Field(default=30, ge=5, le=1440)
    # Só mudam o que o painel destaca (nada é publicado): 0 desliga o destaque por atraso.
    warn_after_days: int = Field(default=0, ge=0, le=365)
    commits_shown: int = Field(default=30, ge=5, le=30)
    show_files: bool = True

    @field_validator("repo")
    @classmethod
    def _validate_repo(cls, value: str) -> str:
        owner, name = value.split("/", 1)
        if owner in {".", ".."} or name in {".", ".."} or ".." in value:
            raise ValueError("Repositório inválido.")
        return value

    @field_validator("branch")
    @classmethod
    def _validate_branch(cls, value: str) -> str:
        if (
            value.startswith("/")
            or value.endswith(("/", ".lock"))
            or "//" in value
            or ".." in value
        ):
            raise ValueError("Nome de ramo inválido.")
        return value


async def read_config(session: AsyncSession) -> DeployWatchConfig:
    row = await session.get(SystemText, KEY)
    if row is None:
        return DeployWatchConfig()
    try:
        return DeployWatchConfig.model_validate(json.loads(row.value))
    except ValueError, ValidationError:
        return DeployWatchConfig()


async def save_config(session: AsyncSession, config: DeployWatchConfig) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))


def status_dir() -> Path:
    override = (settings.deploy_status_dir or "").strip()
    return (
        Path(override)
        if override
        else Path(__file__).resolve().parents[3] / "deploy/status"
    )


def _read_json(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
    except OSError, ValueError:
        return None
    return data if isinstance(data, dict) else None


def _clean(entry: object) -> dict[str, Any] | None:
    """Só os campos conhecidos e com a forma esperada: o arquivo é texto de fora do painel."""
    if not isinstance(entry, dict) or entry.get("state") not in STATE_VALUES:
        return None
    text = lambda key, limit=300: str(entry.get(key) or "")[:limit]
    commit = text("commit", 40)
    return {
        "state": entry["state"],
        "message": text("message"),
        "from": text("from", 12),
        "to": text("to", 12),
        "commit": commit if _SHA.match(commit) else "",
        "subject": text("subject"),
        "mode": text("mode", 12),
        "branch": text("branch", 80),
        "started_at": text("started_at", 32) or None,
        "finished_at": text("finished_at", 32) or None,
    }


def _stamp(path: Path) -> str | None:
    try:
        raw = path.read_text(encoding="utf-8", errors="replace").strip()[:32]
    except OSError:
        return None
    return raw if re.fullmatch(r"[0-9T:.+Z-]{10,32}", raw) else None


def _schedule(directory: Path) -> dict[str, Any] | None:
    """O que o schedule.sh anotou (só leitura): diário, uma vez ou desligado."""
    data = _read_json(directory / "schedule.json")
    if not data or data.get("mode") not in {"daily", "once", "off"}:
        return None
    text = lambda key, limit=40: str(data.get(key) or "")[:limit]
    return {
        "mode": data["mode"],
        "at": text("at"),
        "timezone": text("timezone"),
        "next": text("next", 32) or None,
        "saved_at": text("saved_at", 32) or None,
    }


def read_deploy_status(directory: Path | None = None) -> dict[str, Any]:
    """Último resultado, histórico (mais novo primeiro) e commit no ar, como o update.sh gravou."""
    directory = directory or status_dir()
    last = _clean(_read_json(directory / "last-deploy.json"))
    history: list[dict[str, Any]] = []
    try:
        lines = (
            (directory / "history.jsonl")
            .read_text(encoding="utf-8", errors="replace")
            .splitlines()
        )
    except OSError:
        lines = []
    for line in lines[-HISTORY_LIMIT:]:
        try:
            item = _clean(json.loads(line))
        except ValueError:
            continue
        if item:
            history.append(item)
    history.reverse()
    try:
        running = (
            (directory / "running-commit")
            .read_text(encoding="utf-8", errors="replace")
            .strip()
        )
    except OSError:
        running = ""
    return {
        "schedule": _schedule(directory),
        "available": directory.is_dir() and (last is not None or bool(running)),
        "last": last,
        "history": history,
        "running": running if _SHA.match(running) else None,
        "backup_at": _stamp(directory / "last-backup"),
    }


def read_result() -> dict[str, Any]:
    data = _read_json(RESULT_FILE)
    return data or {}


def _write_result(data: dict[str, Any]) -> None:
    try:
        RESULT_FILE.parent.mkdir(parents=True, exist_ok=True)
        temporary = RESULT_FILE.with_name(f".{RESULT_FILE.name}.{uuid.uuid4().hex}.tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        temporary.replace(RESULT_FILE)
    except OSError:
        event("deploy_watch.write_failed")


def _first_line(message: object) -> str:
    return str(message or "").splitlines()[0][:200] if message else ""


def _rate_limit_message(response: httpx.Response) -> str | None:
    if response.status_code not in {403, 429}:
        return None
    if response.headers.get("x-ratelimit-remaining") == "0":
        reset = response.headers.get("x-ratelimit-reset")
        when = ""
        if reset and reset.isdecimal():
            when = datetime.fromtimestamp(int(reset), UTC).strftime(
                " depois das %H:%M UTC"
            )
        return f"O GitHub limitou as consultas anônimas; tento de novo{when}."
    return "O GitHub recusou a consulta (403)."


async def _get(client: httpx.AsyncClient, path: str) -> httpx.Response:
    return await client.get(
        f"{GITHUB_API}{path}",
        headers={
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": USER_AGENT,
        },
    )


async def fetch_github(
    config: DeployWatchConfig,
    running: str | None,
    client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    """Commit mais novo do ramo e, se houver commit no ar, o que mudou desde ele."""
    owns = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False)
    try:
        head_response = await _get(
            client, f"/repos/{config.repo}/commits/{quote(config.branch, safe='')}"
        )
        if message := _rate_limit_message(head_response):
            return {"error": message}
        if head_response.status_code == 404:
            return {
                "error": "Repositório ou ramo não encontrado (precisa ser público)."
            }
        head_response.raise_for_status()
        raw = head_response.json()
        sha = str(raw.get("sha") or "")
        if not _SHA.match(sha):
            return {"error": "Resposta inesperada do GitHub."}
        commit = raw.get("commit") or {}
        result: dict[str, Any] = {
            "head": {
                "sha": sha,
                "message": _first_line(commit.get("message")),
                "date": (commit.get("committer") or {}).get("date"),
                "url": str(raw.get("html_url") or ""),
            },
            "compare": None,
        }
        if running and running != sha:
            compare = await _get(
                client, f"/repos/{config.repo}/compare/{running}...{sha}"
            )
            if message := _rate_limit_message(compare):
                result["compare_error"] = message
            elif compare.status_code == 404:
                result["compare_error"] = (
                    "O commit no ar não existe mais no GitHub (histórico reescrito?)."
                )
            else:
                compare.raise_for_status()
                result["compare"] = _summarize_compare(compare.json())
        elif running == sha:
            result["compare"] = {
                "status": "identical",
                "ahead_by": 0,
                "behind_by": 0,
                "commits": [],
                "files": 0,
                "file_list": [],
                "files_capped": False,
                "migrations": [],
                "touches_deploy": False,
            }
        return result
    except httpx.HTTPError, ValueError:
        return {"error": "Não consegui falar com o GitHub agora."}
    finally:
        if owns:
            await client.aclose()


def _summarize_compare(raw: dict[str, Any]) -> dict[str, Any]:
    files = [
        f.get("filename", "") for f in raw.get("files") or [] if isinstance(f, dict)
    ]
    commits = [
        {
            "sha": str(item.get("sha") or "")[:8],
            "message": _first_line((item.get("commit") or {}).get("message")),
            "date": ((item.get("commit") or {}).get("committer") or {}).get("date"),
        }
        for item in (raw.get("commits") or [])[-MAX_COMMITS:]
        if isinstance(item, dict)
    ]
    commits.reverse()
    areas: dict[str, int] = {}
    for name in files:
        parts = name.split("/")
        area = "/".join(parts[:2]) if parts[0] in {"apps", "packages"} else parts[0]
        areas[area[:60]] = areas.get(area[:60], 0) + 1
    return {
        "areas": dict(sorted(areas.items(), key=lambda kv: -kv[1])[:8]),
        "status": str(raw.get("status") or ""),
        "ahead_by": int(raw.get("ahead_by") or 0),
        "behind_by": int(raw.get("behind_by") or 0),
        "commits": commits,
        "files": int(raw.get("total_files") or len(files)) if raw.get("files") else 0,
        "file_list": files[:60],
        # O GitHub lista no máximo 300 arquivos por comparação.
        "files_capped": len(files) >= GITHUB_FILE_LIMIT,
        "migrations": [name for name in files if _SCHEMA_FILE.fullmatch(name)][:20],
        "touches_deploy": any(name.startswith("deploy/") for name in files),
    }


def verdict_of(
    config: DeployWatchConfig,
    status: dict[str, Any],
    github: dict[str, Any],
) -> Verdict:
    if not config.enabled:
        return "desligado"
    if github.get("error"):
        return "erro"
    running = status.get("running")
    head = (github.get("head") or {}).get("sha")
    if not running or not head:
        return "sem_registro"
    if running == head:
        return "em_dia"
    compare = github.get("compare") or {}
    state = compare.get("status")
    if state == "ahead":
        return "atrasado"
    if state == "behind":
        return "adiantado"
    if state == "diverged":
        return "divergente"
    return "erro" if github.get("compare_error") else "sem_registro"


async def run_check(db: Database) -> dict[str, Any]:
    """Consulta o GitHub agora e guarda o resultado para o painel."""
    config = await db.read(read_config)
    if not config.enabled:
        return summarize(config)
    status = read_deploy_status()
    fetched = await fetch_github(config, status["running"])
    previous = read_result()
    now = datetime.now(UTC).isoformat()
    record = {
        "repo": config.repo,
        "branch": config.branch,
        "checked_at": now,
        "github": fetched,
        # numa falha, o painel segue mostrando o último dado bom, marcado como antigo
        "last_good": fetched
        if not fetched.get("error")
        else previous.get("last_good") or previous.get("github"),
        "last_good_at": now
        if not fetched.get("error")
        else previous.get("last_good_at"),
    }
    _write_result(record)
    return summarize(config)


def summarize(config: DeployWatchConfig) -> dict[str, Any]:
    status = read_deploy_status()
    result = read_result()
    same_target = (
        result.get("repo") == config.repo and result.get("branch") == config.branch
    )
    github = result.get("github") or {} if same_target else {}
    shown = github
    stale = False
    if github.get("error") and result.get("last_good"):
        shown, stale = result["last_good"], True
    return {
        "config": config.model_dump(),
        "status": status,
        "github": shown,
        "github_error": github.get("error"),
        "stale": stale,
        "checked_at": result.get("checked_at") if same_target else None,
        "last_good_at": result.get("last_good_at") if same_target else None,
        "verdict": verdict_of(config, status, shown),
    }


def is_due(config: DeployWatchConfig, now: datetime | None = None) -> bool:
    """Passou o intervalo escolhido desde a última consulta (ou mudou o repositório/ramo)."""
    result = read_result()
    if result.get("repo") != config.repo or result.get("branch") != config.branch:
        return True
    try:
        last = datetime.fromisoformat(str(result.get("checked_at")))
    except ValueError, TypeError:
        return True
    elapsed = ((now or datetime.now(UTC)) - last).total_seconds()
    return elapsed >= config.interval_minutes * 60


async def deploy_watch_loop() -> None:
    db = Database(async_session)
    await asyncio.sleep(90)  # deixa o servidor subir antes da primeira rodada
    while True:
        try:
            config = await db.read(read_config)
            if config.enabled and is_due(config):
                await run_check(db)
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            event("deploy_watch.failed", error_type=type(error).__name__)
        await asyncio.sleep(60)  # a cada minuto vê se já passou o intervalo escolhido
