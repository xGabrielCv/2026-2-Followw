"""Painel: entrada e tamanho do app."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from api.app_entry import AppEntry, read_entry, save_entry
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.public_courses.service import invalidate_preliminary_policy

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
    invalidate_preliminary_policy()
    return body


class WrappedWindow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wrapped_period: Annotated[str, Field(pattern=r"^(auto|[0-9]{4})$")]
    wrapped_opens: Annotated[str, Field(max_length=20)]
    wrapped_closes: Annotated[str, Field(max_length=20)]


@router.put("/wrapped", dependencies=[auth.require_permission("configure")])
async def change_wrapped(
    body: WrappedWindow, request: Request, db: DatabaseDep
) -> AppEntry:
    async def write(session):
        current = await read_entry(session)
        try:
            updated = AppEntry.model_validate(
                {**current.model_dump(), **body.model_dump()}
            )
        except ValidationError as exc:
            raise HTTPException(
                422, "Informe um período e regras de abertura e fechamento válidos."
            ) from exc
        opens, closes = updated.wrapped_opens, updated.wrapped_closes
        if (
            len(opens) == len(closes) == 10
            and "-" in opens
            and "-" in closes
            and closes < opens
        ):
            raise HTTPException(422, "O fechamento não pode ser anterior à abertura.")
        await save_entry(session, updated)
        await log(
            session,
            "app_entry.wrapped",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )
        return updated

    return await db.write(write)
