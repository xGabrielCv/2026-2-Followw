"""Painel: recap mensal."""

from fastapi import APIRouter, Request

from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log
from api.recap_config import RecapConfig, read_recap, save_recap

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> RecapConfig:
    return await db.read(read_recap)


@router.put("", dependencies=[auth.require_permission("configure")])
async def change(body: RecapConfig, request: Request, db: DatabaseDep) -> RecapConfig:
    async def write(session):
        await save_recap(session, body)
        await log(
            session,
            "recap.change",
            detail=body.model_dump_json(exclude={"title", "message"}),
            actor=request.state.admin,
        )

    await db.write(write)
    return body
