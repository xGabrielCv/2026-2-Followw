"""Painel: aba Notificações (avisos no celular pelo ntfy). Só avisos, nenhum comando."""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from api import notify, notify_watch
from api.core.config import settings
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter()


def _message(
    event: str, config: notify.NotifyConfig, ctx: dict[str, Any] | None = None
) -> dict[str, Any]:
    ctx = ctx if ctx is not None else notify.sample_context(event)
    alert = notify.render(event, ctx, "alert", config)
    out: dict[str, Any] = {
        "alert": _dump(alert, config),
    }
    if notify.CATALOG[event].has_recovery:
        out["recovered"] = _dump(
            notify.render(
                event, ctx | {"until": datetime.now(UTC)}, "recovered", config
            ),
            config,
        )
    return out


def _dump(message: notify.Message, config: notify.NotifyConfig) -> dict[str, Any]:
    return {
        "title": message.title,
        "body": message.body,
        "priority": message.priority,
        "topic": message.topic,
        "topic_name": notify.topic_name(config, message.topic),
    }


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> dict[str, Any]:
    notifier = notify.Notifier(db)
    config = await notifier.config()
    return {
        "config": config.model_dump(),
        "defaults": notify.NotifyConfig().model_dump(),
        "server": await notify.server_status(),
        "subscribe": notify.public_info(config),
        "catalog": notify.catalog_info(),
        "topics": {
            key: {"label": notify.TOPIC_INFO[key][0], "help": notify.TOPIC_INFO[key][1]}
            for key in notify.TOPIC_KEYS
        },
        "previews": {event: _message(event, config) for event in notify.CATALOG},
        "ledger": await notify.read_ledger(db),
        "status": await notify.read_status(db),
        "tracking": {"provider": "ntfy", "interval_seconds": notify_watch.TICK_SECONDS},
    }


@router.put("/config", dependencies=[auth.require_permission("configure")])
async def change(
    body: notify.NotifyConfig, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    async def write(session):
        await notify.save_config(session, body)
        await log(
            session,
            "notify.change",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return await overview(db)


@router.get("/preview", dependencies=[auth.require_permission("operations")])
async def preview(
    db: DatabaseDep,
    event: Annotated[str, Query(max_length=40)],
    live: bool = False,
) -> dict[str, Any]:
    """Como a mensagem chega. `live` usa os números de agora (só relatórios); não envia nada."""
    if event not in notify.CATALOG:
        raise HTTPException(404, "Tipo de aviso desconhecido.")
    config = await notify.Notifier(db).config()
    ctx = None
    if live and event in {"relatorio_diario", "relatorio_semanal"}:
        local = notify.now_brt()

        ctx = await notify_watch.build_report_context(
            db,
            local.date() - timedelta(days=1),
            weekly=event == "relatorio_semanal",
            cfg=config,
        )
    return _message(event, config, ctx)


class TestBody(BaseModel):
    event: str
    live: bool = False


@router.post("/test", dependencies=[auth.require_permission("operations")])
async def send_test(
    body: TestBody, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    """Manda de verdade uma mensagem de exemplo para o celular (marcada como TESTE)."""
    if body.event not in notify.CATALOG:
        raise HTTPException(404, "Tipo de aviso desconhecido.")
    if not notify.configured():
        raise HTTPException(
            409,
            "O servidor de notificações não está instalado aqui. Na VPS ele sobe junto com o Followw.",
        )
    notifier = notify.Notifier(db)
    config = await notifier.config()
    ctx = None
    if body.live and body.event in {"relatorio_diario", "relatorio_semanal"}:
        ctx = await notify_watch.build_report_context(
            db,
            notify.now_brt().date() - timedelta(days=1),
            weekly=body.event == "relatorio_semanal",
            cfg=config,
        )
    outcome = await notifier.publish(
        body.event,
        ctx if ctx is not None else notify.sample_context(body.event),
        manual=True,
        config=config,
    )

    async def write(session):
        await log(
            session,
            "notify.test",
            detail=f"{body.event}: {outcome}",
            actor=request.state.admin,
        )

    await db.write(write)
    if outcome == "falhou":
        raise HTTPException(
            502,
            "O servidor de notificações não aceitou a mensagem. Veja se ele está no ar.",
        )
    return {
        "outcome": outcome,
        "ledger": await notify.read_ledger(db),
        "server": settings.ntfy_url != "",
    }


class PauseBody(BaseModel):
    minutes: Annotated[int, Field(ge=0, le=10080)]


@router.post("/pause", dependencies=[auth.require_permission("operations")])
async def pause(body: PauseBody, request: Request, db: DatabaseDep) -> dict[str, Any]:
    """Pausa os avisos por um tempo (ex.: durante uma manutenção). Zero retoma."""
    until = await notify.set_pause(db, body.minutes)

    async def write(session):
        await log(
            session,
            "notify.pause",
            detail=f"até {until}" if until else "retomado",
            actor=request.state.admin,
        )

    await db.write(write)
    return await notify.read_status(db)
