"""Painel: aviso "O que há de novo" (liga, desliga, força, texto manual e consulta à release)."""

from datetime import UTC, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from api import whats_new
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter(dependencies=[auth.require_permission("configure")])


class WhatsNewView(BaseModel):
    config: whats_new.WhatsNewConfig
    release: whats_new.ReleaseCache | None
    preview: whats_new.PublicWhatsNew | None
    test_text: whats_new.WhatsNewConfig


async def _view(config: whats_new.WhatsNewConfig) -> WhatsNewView:
    return WhatsNewView(
        config=config,
        release=whats_new.read_cache(),
        preview=whats_new.public(config),
        test_text=whats_new.TEST_TEXT,
    )


@router.get("/whats-new")
async def get_whats_new(db: DatabaseDep) -> WhatsNewView:
    return await _view(await db.read(whats_new.read_config))


async def _save(
    db: DatabaseDep, body: whats_new.WhatsNewConfig, request: Request, action: str
) -> whats_new.WhatsNewConfig:
    async def write(session: AsyncSession) -> whats_new.WhatsNewConfig:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext('config:whats-new'))")
        )
        saved = await whats_new.save_config(session, body)
        await log(
            session,
            action,
            detail=f"exibição {saved.display}; fonte {saved.source}",
            actor=request.state.admin,
        )
        return saved

    return await db.write(write)


@router.put("/whats-new")
async def update_whats_new(
    body: whats_new.WhatsNewConfig, request: Request, db: DatabaseDep
) -> WhatsNewView:
    saved = await _save(db, body, request, "community.whats_new")
    if saved.source == "release" and whats_new.is_stale(
        whats_new.read_cache(), saved.repo, datetime.now(UTC)
    ):
        await whats_new.refresh(saved.repo)
    return await _view(saved)


@router.post("/whats-new/refresh")
async def refresh_whats_new(request: Request, db: DatabaseDep) -> WhatsNewView:
    config = await db.read(whats_new.read_config)
    await whats_new.refresh(config.repo)
    return await _view(config)


@router.delete("/whats-new/manual")
async def delete_manual_text(request: Request, db: DatabaseDep) -> WhatsNewView:
    """Apaga o texto escrito à mão e volta à release do GitHub."""
    current = await db.read(whats_new.read_config)
    cleared = current.model_copy(
        update={"source": "release", "version": "", "title": "", "body": ""}
    )
    saved = await _save(db, cleared, request, "community.whats_new_deleted")
    return await _view(saved)
