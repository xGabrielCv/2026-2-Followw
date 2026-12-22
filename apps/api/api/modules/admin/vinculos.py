"""Painel: escolha de vínculo."""

from fastapi import APIRouter, Request

from api.db.main import DatabaseDep
from api.link_config import LinkConfig, read_link_config, save_link_config
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> LinkConfig:
    return await db.read(read_link_config)


@router.put("", dependencies=[auth.require_permission("configure")])
async def change(body: LinkConfig, request: Request, db: DatabaseDep) -> LinkConfig:
    async def write(session):
        await save_link_config(session, body)
        await log(
            session,
            "links.change",
            detail=body.model_dump_json(exclude={"message"}),
            actor=request.state.admin,
        )

    await db.write(write)
    return body
