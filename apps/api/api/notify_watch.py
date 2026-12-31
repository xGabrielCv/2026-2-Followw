"""Vigia: de minuto em minuto olha a saúde do servidor e manda os avisos (ver `notify.py`).

Para não encher o celular: um problema só vira aviso depois de ficar ruim por alguns minutos seguidos
(`confirm_minutes`), só vira "voltou" depois de ficar bom por dois minutos, e continua lembrando só a
cada `reminder_hours`. Quando não dá para medir algo, o estado fica como estava: "não sei" não é "voltou".
Nada aqui lê dados de aluno: só contagens e o estado do servidor.
"""

import asyncio
import shutil
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import psutil
from sqlalchemy import func, select, text

from api import deploy_watch, link_health
from api.core.config import settings
from api.db.main import Database, async_session
from api.db.models import ActiveUser, NetworkBan, Report, Tutorial
from api.flags import TEXTS
from api.logger import event
from api.modules.auth.account import periods
from api.notify import (
    BRASILIA,
    Notifier,
    NotifyConfig,
    _as_datetime,
    now_brt,
    span,
    with_state,
    write_vigia_hint,
)

GOOD_TO_RECOVER = 2
BANS_SPIKE = 10
TICK_SECONDS = 60


@dataclass
class Probes:
    """O que foi medido neste minuto. `None` = não deu para medir."""

    site_ok: bool | None = None
    db_ok: bool | None = None
    memory: float | None = None
    disk: float | None = None
    bans: int | None = None


def step(
    state: dict[str, Any],
    name: str,
    bad: bool | None,
    now: datetime,
    cfg: NotifyConfig,
) -> str | None:
    """Máquina de estados de um problema. Devolve "alerta", "lembrete", "voltou" ou nada."""
    item = state["checks"].setdefault(
        name, {"bad": 0, "good": 0, "since": None, "alerted": False, "last": None}
    )
    if bad is None:
        return None
    if bad:
        item["good"] = 0
        item["bad"] += 1
        item["since"] = item["since"] or now.isoformat()
        if not item["alerted"] and item["bad"] >= cfg.confirm_minutes:
            item.update(alerted=True, last=now.isoformat())
            return "alerta"
        last = _as_datetime(item["last"])
        if (
            item["alerted"]
            and last
            and now - last >= timedelta(hours=cfg.reminder_hours)
        ):
            item["last"] = now.isoformat()
            return "lembrete"
        return None
    item["good"] += 1
    item["bad"] = 0
    if item["good"] >= GOOD_TO_RECOVER and item["alerted"]:
        item["alerted"] = False
        return "voltou"
    if item["good"] >= GOOD_TO_RECOVER:
        item["since"] = None
    return None


async def measure(db: Database) -> Probes:
    probes = Probes()
    try:
        probes.memory = float(psutil.virtual_memory().percent)
        usage = shutil.disk_usage(
            settings.materials_dir if settings.materials_dir else "."
        )
        probes.disk = usage.used / usage.total * 100
    except OSError, ValueError:
        pass
    try:

        async def read(session: Any) -> int:
            await session.execute(text("SELECT 1"))
            return int(
                await session.scalar(
                    select(func.count()).where(
                        NetworkBan.expires_at > datetime.now(UTC)
                    )
                )
                or 0
            )

        probes.bans = await asyncio.wait_for(db.read(read), 8)
        probes.db_ok = True
    except Exception:  # noqa: BLE001
        probes.db_ok = False
    url = settings.notify_probe_url or (
        settings.public_url.rstrip("/") + "/api/health"
        if settings.public_url.startswith("https://")
        else ""
    )
    if url:
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                probes.site_ok = (await client.get(url)).status_code < 500
        except httpx.HTTPError:
            probes.site_ok = False
    return probes


def _day(state: dict[str, Any], moment: datetime) -> dict[str, Any]:
    key = moment.astimezone(BRASILIA).date().isoformat()
    return state["days"].setdefault(
        key, {"checks": 0, "ok": 0, "incidents": [], "sent": 0}
    )


def _since_seconds(item: dict[str, Any], now: datetime) -> float:
    since = _as_datetime(item.get("since"))
    return (now - since).total_seconds() if since else 0.0


def _weekday_clock(moment: datetime) -> str:
    local = moment.astimezone(BRASILIA)
    names = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]
    return f"{names[local.weekday()]} às {local:%H:%M}"


def read_backup_time() -> datetime | None:
    try:
        raw = (deploy_watch.status_dir() / "last-backup").read_text(encoding="utf-8")
    except OSError:
        return None
    return _as_datetime(raw.strip())


def disk_percent() -> float | None:
    try:
        usage = shutil.disk_usage(
            settings.materials_dir if settings.materials_dir else "."
        )
    except OSError:
        return None
    return usage.used / usage.total * 100


async def tick(
    notifier: Notifier,
    probes: Probes,
    now: datetime,
    *,
    client: httpx.AsyncClient | None = None,
) -> list[tuple[str, str]]:
    """Um minuto de vigia. Devolve (aviso, resultado) de tudo que tentou mandar."""
    cfg = await notifier.config()
    done: list[tuple[str, str]] = []
    pending: list[tuple[str, dict[str, Any], str, str, dict[str, Any] | None]] = []

    def update(state: dict[str, Any]) -> bool:
        last_tick = _as_datetime(state["extra"].get("tick"))
        if last_tick and (now - last_tick).total_seconds() < TICK_SECONDS * 0.8:
            return False  # outro processo já fez este minuto
        pending.clear()
        state["extra"]["tick"] = now.isoformat()
        day = _day(state, now)
        # se o banco está fora, o site também cai por causa dele: conta só o banco
        site_bad = None if probes.db_ok is False else _flag(probes.site_ok)
        if probes.site_ok is not None and probes.db_ok is not False:
            day["checks"] += 1
            day["ok"] += int(bool(probes.site_ok))
        rules: list[tuple[str, str, bool | None]] = [
            ("site_fora", "site_fora", site_bad),
            ("banco_fora", "banco_fora", _flag(probes.db_ok)),
            (
                "memoria_alta",
                "memoria_alta",
                None if probes.memory is None else probes.memory > cfg.memory_limit,
            ),
            (
                "disco_cheio",
                "disco_cheio",
                None if probes.disk is None else probes.disk > cfg.disk_full,
            ),
            (
                "disco_enchendo",
                "disco_enchendo",
                None
                if probes.disk is None
                else cfg.disk_tight < probes.disk <= cfg.disk_full,
            ),
        ]
        for name, kind, bad in rules:
            prev = dict(state["checks"][name]) if name in state["checks"] else None
            action = step(state, name, bad, now, cfg)
            if action is None:
                continue
            item = state["checks"][name]
            ctx: dict[str, Any] = {
                "since": _as_datetime(item.get("since")),
                "percent": probes.memory if kind == "memoria_alta" else probes.disk,
                "reminder": action == "lembrete",
                "until": now,
                "seconds": _since_seconds(item, now),
            }
            if action == "voltou":
                if kind in {"site_fora", "banco_fora"}:
                    day["incidents"].append(
                        f"{_weekday_clock(ctx['since'] or now)}, por {span(ctx['seconds'])}"
                    )
                item["since"] = None
            pending.append(
                (kind, ctx, "recovered" if action == "voltou" else "alert", name, prev)
            )
        bans = probes.bans
        if bans is not None:
            history = [
                h
                for h in state["extra"].get("bans", [])
                if (_as_datetime(h[0]) or now) > now - timedelta(minutes=10)
            ]
            history.append([now.isoformat(), bans])
            state["extra"]["bans"] = history
            low = min(h[1] for h in history)
            if bans - low >= BANS_SPIKE:
                pending.append(
                    (
                        "muitos_acessos",
                        {"bans": bans, "before": low},
                        "alert",
                        "bans",
                        None,
                    )
                )
        return True

    if not await with_state(notifier.db, update):
        return done
    for kind, ctx, mode, name, prev in pending:
        outcome = await notifier.publish(
            kind,
            ctx,
            kind=mode,  # type: ignore[arg-type]
            dedupe=name if mode == "recovered" or ctx.get("reminder") else "",
            client=client,
            config=cfg,
            now=now,
        )
        if outcome == "falhou" and prev is not None:
            # só marca alertado/voltou/lembrete depois de entregar ao ntfy
            def rollback_check(
                state: dict[str, Any], name: str = name, prev: dict[str, Any] = prev
            ) -> None:
                current_item = state["checks"].get(name)
                if current_item is None:
                    return
                current_item["alerted"] = prev.get("alerted", False)
                current_item["last"] = prev.get("last")
                if prev.get("since") and not current_item.get("since"):
                    current_item["since"] = prev["since"]

            await with_state(notifier.db, rollback_check)
        done.append((kind, outcome))
    done += await watch_files(notifier, now, cfg, client)
    done += await report_if_due(notifier, now, cfg, client)
    return done


def _flag(value: bool | None) -> bool | None:
    return None if value is None else not value


async def watch_files(
    notifier: Notifier,
    now: datetime,
    cfg: NotifyConfig,
    client: httpx.AsyncClient | None,
) -> list[tuple[str, str]]:
    """Publicação, versão nova, backup e links: tudo que só se lê de arquivos já existentes."""
    done: list[tuple[str, str]] = []
    status = deploy_watch.read_deploy_status()
    last = status.get("last") or {}
    seen_id = f"{last.get('finished_at')}|{last.get('state')}|{last.get('commit')}"
    backup_at = read_backup_time()
    checks: list[tuple[str, dict[str, Any], str, str | None, str | None]] = []

    def inspect(state: dict[str, Any]) -> None:
        checks.clear()
        extra = state["extra"]
        first = "deploy_seen" not in extra
        if last.get("finished_at") and extra.get("deploy_seen") != seen_id:
            if first:
                extra["deploy_seen"] = seen_id
            else:
                started = _as_datetime(last.get("started_at"))
                finished = _as_datetime(last.get("finished_at"))
                ctx = {
                    "subject": last.get("subject"),
                    "reason": last.get("message"),
                    "seconds": (finished - started).total_seconds()
                    if started and finished
                    else 0,
                }
                if last["state"] == "sucesso":
                    checks.append(("deploy_ok", ctx, seen_id, "deploy_seen", seen_id))
                elif last["state"] == "falhou":
                    kind = (
                        "backup_falhou"
                        if str(last.get("message", "")).startswith("Backup")
                        else "deploy_falhou"
                    )
                    checks.append((kind, ctx, seen_id, "deploy_seen", seen_id))
                elif last["state"] == "voltou":
                    checks.append(
                        ("deploy_voltou", ctx, seen_id, "deploy_seen", seen_id)
                    )
                else:
                    extra["deploy_seen"] = seen_id
        elif "deploy_seen" not in extra:
            extra["deploy_seen"] = ""
        if backup_at:
            stamp = backup_at.isoformat()
            if extra.get("backup_seen") is None:
                extra["backup_seen"] = stamp
            elif extra.get("backup_seen") != stamp:
                checks.append(("backup_ok", {}, stamp, "backup_seen", stamp))

    await with_state(notifier.db, inspect)
    if status.get("available"):
        old = backup_at is None or now - backup_at > timedelta(days=cfg.backup_days)
        if old:
            checks.append(("backup_atrasado", {"last": backup_at}, "", None, None))
        result = deploy_watch.read_result().get("github") or {}
        compare = result.get("compare") or {}
        ahead = int(compare.get("ahead_by") or 0)
        if compare.get("status") == "ahead" and ahead:
            checks.append(
                (
                    "versao_nova",
                    {
                        "count": ahead,
                        "subject": (compare.get("commits") or [{}])[0].get("message"),
                        "migration": bool(compare.get("migrations")),
                    },
                    "",
                    None,
                    None,
                )
            )
    broken = [
        key
        for key, value in (link_health.read_results().get("items") or {}).items()
        if isinstance(value, dict) and value.get("status") == "quebrado"
    ]
    if broken:
        names = [TEXTS[k][0] if k in TEXTS else k for k in sorted(broken)]
        checks.append(
            (
                "link_quebrado",
                {"names": names[:5], "extra": max(0, len(names) - 5)},
                "",
                None,
                None,
            )
        )
    for kind, ctx, dedupe, mark_key, mark_val in checks:
        outcome = await notifier.publish(
            kind, ctx, dedupe=dedupe, client=client, config=cfg, now=now
        )
        if mark_key and mark_val and outcome != "falhou":

            def mark_seen(
                state: dict[str, Any], k: str = mark_key, v: str = mark_val
            ) -> None:
                state["extra"][k] = v

            await with_state(notifier.db, mark_seen)
        done.append((kind, outcome))
    return done


# ---------------------------------------------------------------- relatórios


async def build_report_context(
    db: Database, day: date, *, weekly: bool, cfg: NotifyConfig
) -> dict[str, Any]:
    """Números do dia (ou da semana) que terminou. Só contagens, nada de pessoas."""
    start = day - timedelta(days=6) if weekly else day
    keys = [
        (start + timedelta(days=i)).isoformat() for i in range((day - start).days + 1)
    ]
    ledger_cut = datetime.combine(start, datetime.min.time(), BRASILIA)

    async def read(session: Any) -> dict[str, Any]:
        users = await session.scalar(
            select(func.count()).where(
                ActiveUser.period == periods(day)[1 if weekly else 0]
            )
        )
        pending = int(
            await session.scalar(
                select(func.count())
                .select_from(Report)
                .where(Report.status == "pending")
            )
            or 0
        ) + int(
            await session.scalar(
                select(func.count())
                .select_from(Tutorial)
                .where(Tutorial.status == "pending")
            )
            or 0
        )
        return {"users": users, "pending": pending}

    try:
        data = await db.read(read)
    except Exception:  # noqa: BLE001
        data = {"users": None, "pending": 0}

    def collect(state: dict[str, Any]) -> dict[str, Any]:
        days = [state["days"].get(k) or {} for k in keys]
        held = sum(
            1
            for item in state["ledger"]
            if item["state"] in {"guardada", "agrupada"}
            and (_as_datetime(item["at"]) or ledger_cut) >= ledger_cut
        )
        return {
            "checks_total": sum(d.get("checks", 0) for d in days),
            "checks_ok": sum(d.get("ok", 0) for d in days),
            "incidents": [i for d in days for i in d.get("incidents", [])],
            "sent": sum(d.get("sent", 0) for d in days),
            "held": held,
        }

    stats = await with_state(db, collect)
    last_deploy = deploy_watch.read_deploy_status().get("last") or {}
    result = deploy_watch.read_result().get("github") or {}
    compare = result.get("compare") or {}
    backup_at = read_backup_time()
    broken = sum(
        1
        for v in (link_health.read_results().get("items") or {}).values()
        if isinstance(v, dict) and v.get("status") == "quebrado"
    )
    return {
        "date": day,
        "start": start,
        **data,
        **stats,
        "disk_percent": disk_percent(),
        "disk_tight": cfg.disk_tight,
        "disk_full": cfg.disk_full,
        "memory_percent": float(psutil.virtual_memory().percent),
        "backup_at": backup_at,
        "backup_old": bool(
            backup_at is None
            or datetime.now(UTC) - backup_at > timedelta(days=cfg.backup_days)
        )
        if deploy_watch.read_deploy_status().get("available")
        else False,
        "deploy_subject": last_deploy.get("subject")
        if last_deploy.get("state") in {"sucesso", "voltou"}
        else None,
        "deploy_at": last_deploy.get("finished_at"),
        "versions_waiting": int(compare.get("ahead_by") or 0)
        if compare.get("status") == "ahead"
        else 0,
        "links_broken": broken,
    }


async def report_if_due(
    notifier: Notifier,
    now: datetime,
    cfg: NotifyConfig,
    client: httpx.AsyncClient | None,
) -> list[tuple[str, str]]:
    """Relatório do dia na hora escolhida; o da semana vai junto às segundas.

    Se o servidor estava desligado na hora, manda assim que voltar (no mesmo dia).
    """
    local = now.astimezone(BRASILIA)
    if local.strftime("%H:%M") < cfg.report_time:
        return []
    today = local.date().isoformat()
    done: list[tuple[str, str]] = []
    wanted = [("relatorio_diario", False)]
    if local.weekday() == 0:
        wanted.append(("relatorio_semanal", True))
    for kind, weekly in wanted:
        claim: dict[str, bool] = {}

        def mark(
            state: dict[str, Any], kind: str = kind, claim: dict[str, bool] = claim
        ) -> None:
            claim.clear()
            report = state["report"]
            if report.get(kind) == today:
                return
            if report.get(f"{kind}:day") != today:
                report[f"{kind}:day"] = today
                report[f"{kind}:tries"] = 0
            if report[f"{kind}:tries"] >= 3:
                return
            report[f"{kind}:tries"] += 1
            claim["go"] = True

        await with_state(notifier.db, mark)
        if not claim.get("go"):
            continue
        ctx = await build_report_context(
            notifier.db,
            local.date() - timedelta(days=1),
            weekly=weekly,  # type: ignore[arg-type]
            cfg=cfg,
        )
        outcome = await notifier.publish(
            kind, ctx, dedupe=today, client=client, config=cfg, now=now
        )
        if outcome != "falhou":

            def finish(state: dict[str, Any], kind: str = kind) -> None:
                state["report"][kind] = today

            await with_state(notifier.db, finish)
        done.append((kind, outcome))
    return done


async def notify_watch_loop() -> None:
    db = Database(async_session)
    notifier = Notifier(db)
    await asyncio.sleep(75)  # deixa o servidor subir antes da primeira rodada
    while True:
        try:
            cfg = await notifier.config()
            if cfg.enabled and settings.ntfy_url.strip():
                write_vigia_hint(cfg)
                await tick(notifier, await measure(db), datetime.now(UTC))
        except asyncio.CancelledError:
            raise
        except Exception as error:  # noqa: BLE001
            event("notify_watch.failed", error_type=type(error).__name__)
        await asyncio.sleep(TICK_SECONDS)


__all__ = ["Probes", "notify_watch_loop", "now_brt", "tick"]
