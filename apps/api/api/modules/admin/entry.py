"""Painel: entrada e tamanho do app."""

from fastapi import APIRouter, Request

from api.app_entry import AppEntry, read_entry, save_entry
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> AppEntry:
    return await db.read(read_entry)


@router.put("", dependencies=[auth.require_permission("configure")])
async def change(body: AppEntry, request: Request, db: DatabaseDep) -> AppEntry:
    async def write(session):
        await save_entry(session, body)
        await log(
            session,
            "app_entry.change",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return body
