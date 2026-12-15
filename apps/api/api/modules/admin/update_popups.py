"""Painel: avisos de atualização e lembretes (liga, desliga e modo de teste de cada um)."""

from fastapi import APIRouter, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from api import update_popups
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter(dependencies=[auth.require_permission("configure")])


@router.get("/update-popups")
async def get_update_popups(db: DatabaseDep) -> update_popups.UpdatePopupsConfig:
    return await db.read(update_popups.read_config)


@router.put("/update-popups")
async def put_update_popups(
    body: update_popups.UpdatePopupsConfig, request: Request, db: DatabaseDep
) -> update_popups.UpdatePopupsConfig:
    async def write(session: AsyncSession) -> update_popups.UpdatePopupsConfig:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext('config:update-popups'))")
        )
        saved = await update_popups.save_config(session, body)
        modes = [f"{name} {rule.mode}" for name, rule in saved if hasattr(rule, "mode")]
        await log(
            session,
            "community.update_popups",
            detail="; ".join(modes),
            actor=request.state.admin,
        )
        return saved

    return await db.write(write)
