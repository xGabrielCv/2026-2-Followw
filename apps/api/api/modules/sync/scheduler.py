"""Agendador interno: cada processo olha o relógio, mas só um ganha a concessão de cada execução."""

import asyncio
import logging
import secrets
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from api.campus_transport import sync_transport
from api.db.context import apply_context, use_context
from api.db.main import Database
from api.logger import event
from api.modules.sync import service, sources
from api.modules.sync.models import SyncState
from api.modules.sync.schedule import SOURCES, SyncSettings

Executor = Callable[[SyncSettings], Awaitable[service.Outcome]]
# Concessão curta e renovada enquanto a tarefa vive: se o processo morre, a fonte
# volta a ficar livre em minutos, não só depois do tempo máximo da coleta.
LEASE = timedelta(seconds=180)
LEASE_RENEWAL_SECONDS = 45


async def _audit_request(session, actor, action, source, resource="all"):
    if actor is None:
        return
    from api.modules.admin.service import log

    with use_context(scope="admin"):
        await apply_context(session)
        await log(session, action, "sync", source, resource, actor=actor)
        await session.flush()
    await apply_context(session)


class SyncScheduler:
    def __init__(
        self,
        sessionmaker: async_sessionmaker[AsyncSession],
        executors: dict[str, Executor] | None = None,
        tick_seconds: float = 30,
    ) -> None:
        self._database = Database(sessionmaker)
        self._sessionmaker = sessionmaker
        # Identifica este processo na concessão; aleatório, sem relação com pessoas.
        self.owner = secrets.token_hex(8)
        self._tick_seconds = tick_seconds
        self._loop_task: asyncio.Task[None] | None = None
        self._running: dict[str, asyncio.Task[None]] = {}
        self.executors: dict[str, Executor] = executors or {
            "transport": lambda _settings: sync_transport(),
            "equivalences": lambda settings: sources.run_equivalences(
                settings.timeout_seconds, settings.equivalences_cycle_days
            ),
            "restaurant": lambda settings: sources.run_restaurant(
                self._sessionmaker, settings.timeout_seconds
            ),
            "tamburetei": lambda settings: sources.run_tamburetei(
                settings.timeout_seconds
            ),
            "dpo": lambda settings: sources.run_dpo(settings.timeout_seconds),
            "cebraspe": lambda settings: sources.run_cebraspe(settings.timeout_seconds),
        }

    async def start(self, tick_seconds: float | None = None) -> None:
        if tick_seconds is not None:
            self._tick_seconds = tick_seconds
        if self._loop_task is None:
            self._loop_task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        tasks = [*self._running.values()]
        if self._loop_task:
            tasks.append(self._loop_task)
        for task in tasks:
            if not task.cancelling():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._running.clear()
        self._loop_task = None

    async def _loop(self) -> None:
        while True:
            try:
                await self.tick()
            except asyncio.CancelledError:
                raise
            except Exception as error:  # noqa: BLE001 — o agendador nunca derruba a API
                event(
                    "sync.tick_failed",
                    level=logging.WARNING,
                    error_type=type(error).__name__,
                )
            await asyncio.sleep(self._tick_seconds)

    async def tick(self) -> list[str]:
        """Dispara o que venceu; devolve as fontes que este processo começou a executar."""
        started: list[str] = []
        with use_context(scope="sync"):
            settings = await self._database.read(service.load_settings)

            async def cancelled(session):
                return list(
                    await session.scalars(
                        select(SyncState.source).where(
                            SyncState.lease_owner == self.owner,
                            SyncState.cancel_requested.is_(True),
                        )
                    )
                )

            requested = await self._database.read(cancelled)
        for source in requested:
            if (task := self._running.get(source)) and not task.cancelling():
                task.cancel()
        if not settings.scheduler_enabled:
            return started
        for source in SOURCES:
            if (
                not settings.enabled_for(source)
                or source in self._running
                or (source != "catalog" and source not in self.executors)
            ):
                continue
            if await self._claim(source, settings, force=False):
                await self._launch(source, settings, "schedule")
                started.append(source)
        return started

    async def _claim(
        self,
        source: str,
        settings: SyncSettings,
        *,
        force: bool,
        resource: str = "all",
        actor=None,
    ) -> bool:
        now = datetime.now(UTC)
        lease = LEASE

        async def operation(session: AsyncSession) -> bool:
            legacy = None
            if source == "catalog":
                legacy = sources.legacy_last_update()
            elif source == "tamburetei":
                legacy = sources.tamburetei_last_update()
            elif source == "dpo":
                legacy = sources.dpo_last_update()
            await service.ensure_state(
                session,
                source,
                now,
                settings,
                legacy,
            )
            claimed = await service.claim(
                session, source, self.owner, now, lease, force=force, resource=resource
            )
            if claimed:
                await _audit_request(session, actor, "sync.run", source, resource)
            return claimed

        with use_context(scope="sync"):
            return await self._database.write(operation)

    async def _launch(
        self, source: str, settings: SyncSettings, trigger: str, resource: str = "all"
    ) -> None:
        task = asyncio.create_task(self._execute(source, settings, trigger, resource))
        self._running[source] = task
        task.add_done_callback(lambda _task: self._running.pop(source, None))
        await asyncio.sleep(0)

    async def _execute(
        self, source: str, settings: SyncSettings, trigger: str, resource: str = "all"
    ) -> None:
        started_at = datetime.now(UTC)
        event("sync.start", source=source, trigger=trigger)
        if source == "equivalences" and trigger == "manual":
            # "Sincronizar agora" relê tudo; o horário automático relê só a fatia do dia.
            settings_run = settings.model_copy(update={"equivalences_cycle_days": 1})
        else:
            settings_run = settings
        renewal = asyncio.create_task(self._renew(source))
        try:
            outcome = (
                await sources.run_catalog(
                    settings.timeout_seconds,
                    resource,
                    scheduled=trigger == "schedule",
                    old_curricula_days=settings.old_curricula_interval_days
                    if settings.old_curricula_enabled
                    else 0,
                )
                if source == "catalog"
                and (resource != "all" or source not in self.executors)
                else await self.executors[source](settings_run)
            )
        except asyncio.CancelledError:
            outcome = service.Outcome(
                "cancelled",
                error="Execução interrompida; última versão válida preservada.",
            )
        except Exception as error:  # noqa: BLE001 — falha da fonte vira registro, não exceção
            outcome = service.Outcome(
                "failed", error=f"Erro interno: {type(error).__name__}"
            )

        finally:
            renewal.cancel()

        async def record(session: AsyncSession) -> None:
            await service.finish(
                session, source, self.owner, trigger, started_at, outcome, settings
            )

        with use_context(scope="sync"):
            await self._database.write(record)
        event("sync.finish", source=source, trigger=trigger, outcome=outcome.status)

    async def _renew(self, source: str) -> None:
        while True:
            await asyncio.sleep(LEASE_RENEWAL_SECONDS)

            async def operation(session: AsyncSession) -> None:
                await service.renew(session, source, self.owner, LEASE)

            try:
                with use_context(scope="sync"):
                    await self._database.write(operation)
            except Exception as error:  # noqa: BLE001 — tenta de novo na próxima volta
                event(
                    "sync.renew_failed",
                    level=logging.WARNING,
                    error_type=type(error).__name__,
                )

    async def trigger(self, source: str, resource: str = "all", *, actor=None) -> str:
        """Execução manual em segundo plano. Devolve `started`, `busy` ou `cooldown`."""
        if source not in SOURCES:
            raise ValueError("Fonte desconhecida.")
        with use_context(scope="admin"):
            settings = await self._database.read(service.load_settings)
        if source in self._running:
            return "busy"
        now = datetime.now(UTC)

        async def cooling(session: AsyncSession) -> bool:
            state = await service.ensure_state(session, source, now, settings)
            last = state.last_attempt_at
            return last is not None and now - last < timedelta(
                seconds=settings.manual_cooldown_seconds
            )

        with use_context(scope="sync"):
            if await self._database.write(cooling):
                return "cooldown"
        if not await self._claim(
            source, settings, force=True, resource=resource, actor=actor
        ):
            return "busy"
        await self._launch(source, settings, "manual", resource)
        return "started"

    async def cancel(self, source: str, *, actor=None) -> bool:
        async def write(session):
            state = await session.get(SyncState, source, with_for_update=True)
            if (
                state is None
                or state.lease_until is None
                or state.lease_until <= datetime.now(UTC)
            ):
                return False
            state.cancel_requested = True
            await _audit_request(session, actor, "sync.cancel", source)
            return True

        with use_context(scope="sync"):
            changed = await self._database.write(write)
        if changed and (task := self._running.get(source)) and not task.cancelling():
            task.cancel()
        return changed

    def running(self) -> list[str]:
        return sorted(self._running)


_scheduler: SyncScheduler | None = None


def get_scheduler() -> SyncScheduler:
    global _scheduler
    if _scheduler is None:
        from api.db.main import async_session

        _scheduler = SyncScheduler(async_session)
    return _scheduler
