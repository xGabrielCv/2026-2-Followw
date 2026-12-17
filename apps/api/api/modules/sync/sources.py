"""O que cada fonte faz. Lista fechada: a administração escolhe uma delas, nunca um comando."""

import asyncio
import csv
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from unb_browser import Campus

from api.modules.public_restaurant.service import (
    RestaurantPersistenceError,
    RestaurantService,
)
from api.modules.sync.service import Outcome

ROOT = Path(__file__).resolve().parents[5]
SCRIPT = ROOT / "scripts" / "update_data.py"
TAMBURETEI_SCRIPT = ROOT / "scripts" / "sync_tamburetei.py"
DPO_SCRIPT = ROOT / "scripts" / "sync_dpo.py"
CEBRASPE_SCRIPT = ROOT / "scripts" / "sync_cebraspe.py"
DATA = ROOT / "packages" / "sigaa-client" / "data"
# gravados pelo scripts/update_data.py quando relê as matrizes ativas e as inativas
CURRICULA_MARKER = ROOT / ".local" / "catalog-structure.updated"
OLD_CURRICULA_MARKER = ROOT / ".local" / "catalog-old-structure.updated"
PROFESSORS = ROOT / ".local" / "data" / "professors.csv"
# Marca deixada pelo script de atualização; evita refazer na subida o que acabou de ser feito.
MARKER = ROOT / ".local" / "update.json"
CALENDAR = ROOT / ".local" / "data" / "academic_calendar.json"
_DEFAULT_TAMBURETEI_META = ROOT / ".local" / "data" / "tamburetei" / "meta.json"
TAMBURETEI_META = _DEFAULT_TAMBURETEI_META
_SECRET = re.compile(r"(://[^/\s:@]+:)[^@\s]+@")
_WINDOWS = sys.platform == "win32"
# CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
_WINDOWS_FLAGS = 0x00000200 | 0x08000000


_CAUSE = re.compile(r"^(?:[\w.]+\.)?\w*(?:Error|Exception|Timeout)\b.*")


def cause(output: str) -> str:
    """A última exceção escrita pelo coletor: diz por que a etapa falhou."""
    for line in reversed(output.splitlines()):
        line = line.strip()
        if _CAUSE.match(line) and "CalledProcessError" not in line:
            return _SECRET.sub(r"\1***@", line)[:220]
    return ""


def summarize(output: str) -> str:
    """Última linha útil, sem credenciais de URL e com tamanho limitado."""
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    return _SECRET.sub(r"\1***@", lines[-1])[:300] if lines else "sem saída"


def legacy_last_update() -> datetime | None:
    try:
        value = json.loads(MARKER.read_text(encoding="utf-8"))["updated_at"]
        moment = datetime.fromisoformat(value)
    except OSError, ValueError, KeyError, TypeError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def tamburetei_last_update() -> datetime | None:
    meta_path = TAMBURETEI_META
    if meta_path == _DEFAULT_TAMBURETEI_META:
        override = os.environ.get("TAMBURETEI_DATA_DIR", "").strip()
        if override:
            meta_path = Path(override) / "meta.json"
    try:
        value = json.loads(meta_path.read_text(encoding="utf-8"))["checked_at"]
        moment = datetime.fromisoformat(value)
    except OSError, ValueError, KeyError, TypeError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def dpo_last_update() -> datetime | None:
    from api import dpo_anuario

    value = dpo_anuario.updated_at()
    try:
        moment = datetime.fromisoformat(value) if value else None
    except ValueError:
        return None
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def catalog_files() -> list[Path]:
    files = sorted(DATA.glob("*.csv")) if DATA.exists() else []
    return files + ([PROFESSORS] if PROFESSORS.exists() else [])


def catalog_content_hash() -> tuple[str, int]:
    digest = hashlib.sha256()
    records = 0
    for file in catalog_files():
        with file.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.DictReader(stream))
        canonical = sorted(
            json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
            for row in rows
        )
        content = "\n".join(canonical).encode("utf-8")
        digest.update(file.name.encode() + b"\0" + hashlib.sha256(content).digest())
        if file.name == "classrooms.csv":
            records = len(rows)
    return digest.hexdigest(), records


async def _kill_tree(process: subprocess.Popen) -> None:
    if process.poll() is not None:
        return
    if _WINDOWS:
        try:
            await asyncio.to_thread(
                subprocess.run,
                ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
                timeout=10,
                creationflags=_WINDOWS_FLAGS,
            )
        except subprocess.TimeoutExpired:
            process.kill()
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    await asyncio.to_thread(process.wait, timeout=10)


CATALOG_STAGES = {
    "calendar": "Calendário acadêmico",
    "collect_units": "Unidades",
    "collect_curricula": "Estruturas curriculares",
    "collect_classrooms": "Ofertas de turmas",
    "collect_subjects": "Disciplinas",
    "collect_professors": "Docentes",
    "load_database": "Gravação no PostgreSQL",
}
_catalog_progress: Path | None = None


def catalog_stage() -> str | None:
    if _catalog_progress is None:
        return None
    try:
        return CATALOG_STAGES.get(_catalog_progress.read_text(encoding="ascii"))
    except OSError, UnicodeError:
        return None


def equivalences_hash() -> tuple[str, int]:
    """Muda quando disciplinas ou regras mudam; conta as regras por currículo."""
    digest = hashlib.sha256()
    rules = 0
    for name in ("subjects.csv", "curriculum_equivalences.csv"):
        file = DATA / name
        if not file.exists():
            continue
        content = file.read_bytes()
        digest.update(name.encode() + b"\0" + hashlib.sha256(content).digest())
        if name == "curriculum_equivalences.csv":
            rules = max(content.count(b"\n") - 1, 0)
    return digest.hexdigest(), rules


async def run_equivalences(timeout: int, cycle_days: int) -> Outcome:
    """Relê disciplinas e equivalências: todas com ciclo 1, senão a fatia do dia."""
    share = None
    if cycle_days > 1:
        share = f"{datetime.now(UTC).date().toordinal() % cycle_days}/{cycle_days}"
    outcome = await run_catalog(timeout, "subjects", share=share)
    if outcome.status != "success":
        return outcome
    content_hash, rules = await asyncio.to_thread(equivalences_hash)
    return Outcome(
        "success",
        records=rules,
        content_hash=content_hash,
        metrics={
            key: value
            for key, value in outcome.metrics.items()
            if key in {"institutional_calls", "duration_ms"}
        },
    )


async def run_catalog(
    timeout: int,
    resource: str = "all",
    *,
    scheduled: bool = False,
    share: str | None = None,
    old_curricula_days: int | None = None,
) -> Outcome:
    """Roda o coletor público fora do processo da API: não bloqueia pedidos nem trava o loop."""
    if not SCRIPT.exists():
        return Outcome("skipped", error="Script de atualização indisponível aqui.")
    started = datetime.now(UTC)
    arguments = {
        "all": [],
        "professors": ["--professors"],
        "offers": ["--offers-only"],
        "subjects": ["--subjects-only"],
        "curricula": ["--curricula-only"],
        "old_curricula": ["--old-curricula-only"],
        "units": ["--units-only"],
        "calendar": ["--calendar-only"],
    }
    if resource not in arguments:
        raise ValueError("Recurso de catálogo desconhecido.")
    old_calendar = (
        CALENDAR.read_bytes() if resource == "calendar" and CALENDAR.exists() else None
    )
    # Popen também funciona no SelectorEventLoop que o uvicorn usa com reload no Windows.
    global _catalog_progress
    with tempfile.TemporaryDirectory() as folder, tempfile.TemporaryFile() as output:
        progress = Path(folder) / "stage"
        _catalog_progress = progress
        creation = asyncio.create_task(
            asyncio.to_thread(
                subprocess.Popen,
                [
                    sys.executable,
                    str(SCRIPT),
                    *arguments[resource],
                    *(["--scheduled"] if scheduled else []),
                    *(["--refresh-share", share] if share else []),
                    *(
                        ["--old-curricula-days", str(old_curricula_days)]
                        if old_curricula_days is not None
                        else []
                    ),
                ],
                cwd=ROOT,
                env={
                    **os.environ,
                    "PYTHONUTF8": "1",
                    "FOLLOWW_CATALOG_PROGRESS": str(progress),
                },
                stdout=output,
                stderr=subprocess.STDOUT,
                # grupo próprio: o tempo limite encerra o coletor e os filhos, não a API
                creationflags=_WINDOWS_FLAGS if _WINDOWS else 0,
                start_new_session=not _WINDOWS,
            )
        )
        try:
            process = await asyncio.shield(creation)
        except asyncio.CancelledError:
            process = await creation
            await _kill_tree(process)
            raise
        deadline = time.monotonic() + timeout
        try:
            while process.poll() is None:
                if time.monotonic() >= deadline:
                    await _kill_tree(process)
                    return Outcome(
                        "failed",
                        error=f"Excedeu o limite de {timeout} segundos ({catalog_stage() or 'inicialização'}).",
                    )
                if os.fstat(output.fileno()).st_size > 2 * 1024 * 1024:
                    await _kill_tree(process)
                    return Outcome(
                        "failed", error="Coletor excedeu o limite de saída técnica."
                    )
                await asyncio.sleep(0.2)
        except asyncio.CancelledError:
            await _kill_tree(process)
            raise
        if process.returncode != 0:
            output.seek(0)
            why = cause(output.read().decode("utf-8", errors="replace"))
            return Outcome(
                "failed",
                error=(
                    f"Código {process.returncode}: falha em «{catalog_stage() or 'Inicialização'}»."
                    + (f" Causa: {why}" if why else "")
                ),
            )
    content_hash, records = await asyncio.to_thread(catalog_content_hash)
    if resource == "calendar":
        changed = CALENDAR.read_bytes() != old_calendar
        return Outcome(
            "success",
            records=records,
            content_hash=content_hash,
            metrics={"inserted": 0, "changed": int(changed), "removed": 0},
        )
    metrics = {}
    allowed = {
        "before",
        "after",
        "inserted",
        "changed",
        "unchanged",
        "removed",
        "inactivated",
        "institutional_calls",
        "stale_steps",
        "duration_ms",
        "database_bytes_before",
        "database_bytes_after",
        "index_bytes_before",
        "index_bytes_after",
    }
    try:
        if (
            MARKER.stat().st_mtime >= started.timestamp()
            and MARKER.stat().st_size <= 65536
        ):
            values = json.loads(MARKER.read_text(encoding="utf-8")).get("metrics", {})
            metrics = {
                key: value
                for key, value in values.items()
                if key in allowed and type(value) is int and 0 <= value <= 10**15
            }
    except OSError, ValueError, TypeError, AttributeError:
        pass
    return Outcome(
        "success", records=records, content_hash=content_hash, metrics=metrics
    )


async def run_restaurant(
    sessionmaker: async_sessionmaker[AsyncSession], timeout: int
) -> Outcome:
    """Atualiza o cache do cardápio de cada campus pelo mesmo caminho dos pedidos."""
    service = RestaurantService(sessionmaker)
    digest = hashlib.sha256()
    days_total = 0
    failures = 0
    persistence_failed = False
    last_error = "erro"
    campuses = list(Campus)
    for campus in campuses:
        try:
            days = await asyncio.wait_for(service.refresh(campus), min(timeout, 120))
        except RestaurantPersistenceError:
            failures += 1
            persistence_failed = True
            continue
        except Exception as error:  # noqa: BLE001 — uma origem fora do ar não derruba as outras
            failures += 1
            last_error = type(error).__name__
            continue
        digest.update(f"{campus}:".encode())
        for day in sorted(days, key=lambda item: item.date):
            digest.update(day.model_dump_json(exclude_unset=True).encode())
        days_total += len(days)
    if persistence_failed:
        return Outcome("failed", error="Falha ao persistir o cardápio do RU.")
    if failures == len(campuses):
        return Outcome("failed", error=f"Site do RU indisponível ({last_error}).")
    return Outcome("success", records=days_total, content_hash=digest.hexdigest())


def _failure(raw_out: str, label: str) -> str:
    """Usa a mensagem que o próprio script explica (JSON na última linha), quando houver."""
    lines = [line.strip() for line in raw_out.splitlines() if line.strip()]
    try:
        detail = json.loads(lines[-1]).get("error") if lines else None
    except ValueError, AttributeError:
        detail = None
    if isinstance(detail, str) and detail:
        return _SECRET.sub(r"\1***@", detail)[:300]
    return f"Falha na sincronização {label}: {summarize(raw_out)}"


async def _run_script(
    script: Path, timeout: int, label: str, max_output: int = 1024 * 1024
) -> Outcome:
    """Roda um script de dados públicos fora da API e lê o resumo JSON da última linha."""
    if not script.exists():
        return Outcome(
            "skipped", error=f"Script de sincronização {label} indisponível aqui."
        )
    with tempfile.TemporaryFile() as output:
        creation = asyncio.create_task(
            asyncio.to_thread(
                subprocess.Popen,
                [sys.executable, str(script)],
                cwd=ROOT,
                env={**os.environ, "PYTHONUTF8": "1"},
                stdout=output,
                stderr=subprocess.STDOUT,
                creationflags=_WINDOWS_FLAGS if _WINDOWS else 0,
                start_new_session=not _WINDOWS,
            )
        )
        try:
            process = await asyncio.shield(creation)
        except asyncio.CancelledError:
            process = await creation
            await _kill_tree(process)
            raise
        deadline = time.monotonic() + timeout
        try:
            while process.poll() is None:
                if time.monotonic() >= deadline:
                    await _kill_tree(process)
                    return Outcome(
                        "failed", error=f"Excedeu o limite de {timeout} segundos."
                    )
                if os.fstat(output.fileno()).st_size > max_output:
                    await _kill_tree(process)
                    return Outcome(
                        "failed",
                        error=f"Sincronização {label} excedeu o limite de saída.",
                    )
                await asyncio.sleep(0.2)
        except asyncio.CancelledError:
            await _kill_tree(process)
            raise
        output.seek(0)
        raw_out = output.read().decode("utf-8", errors="replace")
        if process.returncode != 0:
            return Outcome("failed", error=_failure(raw_out, label))
    try:
        lines = [line.strip() for line in raw_out.splitlines() if line.strip()]
        summary = json.loads(lines[-1]) if lines else {}
    except ValueError:
        summary = {}
    if not isinstance(summary, dict):
        summary = {}
    records = summary.get("records") if isinstance(summary.get("records"), int) else 0
    content_hash = str(summary["content_hash"]) if summary.get("content_hash") else None
    status = "unchanged" if summary.get("status") == "unchanged" else "success"
    return Outcome(status, records=records, content_hash=content_hash)


async def run_tamburetei(timeout: int) -> Outcome:
    """Atualiza localmente os dados públicos do Tamburetei UnB (PAS e taxas) com diff e backups."""
    return await _run_script(TAMBURETEI_SCRIPT, min(timeout, 300), "Tamburetei")


async def run_dpo(timeout: int) -> Outcome:
    """Confere o Anuário do DPO: baixa só a edição nova ou a preliminar que mudou."""
    return await _run_script(DPO_SCRIPT, min(timeout, 600), "DPO")


async def run_cebraspe(timeout: int) -> Outcome:
    """Coleta boletins oficiais do Cebraspe (PAS >= 2018, Vestibular UnB e Acesso Enem)."""
    return await _run_script(CEBRASPE_SCRIPT, min(timeout, 600), "Cebraspe")
