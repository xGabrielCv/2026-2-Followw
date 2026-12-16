"""Painel: ligar e desligar o acesso pelos outros aparelhos (só no ambiente local)."""

import asyncio
from ipaddress import ip_address

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from starlette.requests import HTTPConnection

from api import remote_access
from api.core.config import settings
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log

router = APIRouter()


def from_another_device(request: HTTPConnection) -> bool:
    """Veio pelo Tailscale? O `serve` sempre informa o endereço de quem chamou."""
    for hop in request.headers.get("x-forwarded-for", "").split(","):
        try:
            if not ip_address(hop.strip()).is_loopback:
                return True
        except ValueError:
            continue
    return ".ts.net" in request.headers.get("x-forwarded-host", "") + (
        request.headers.get("host", "")
    )


async def guard_remote_admin(request: HTTPConnection) -> None:
    """Sem a permissão explícita, o painel só abre no próprio computador."""
    if settings.environment == "production":
        return
    if from_another_device(request) and not remote_access.load().get("allow_admin"):
        raise HTTPException(
            403, "O painel está bloqueado para outros aparelhos neste computador."
        )


@router.get("", dependencies=[auth.require_permission("owner")])
async def overview() -> dict:
    return await asyncio.to_thread(remote_access.status)


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    allow_admin: bool = False


@router.put("", dependencies=[auth.require_permission("owner")])
async def change(body: Change, request: Request, db: DatabaseDep) -> dict:
    if settings.environment == "production":
        raise HTTPException(409, "Só existe no ambiente local.")
    # Quem está em outro aparelho não amplia o próprio acesso nem se desliga sem querer.
    if from_another_device(request):
        raise HTTPException(403, "Altere isto no próprio computador.")

    def apply() -> dict:
        remote_access.save(allow_admin=body.allow_admin)
        return remote_access.enable() if body.enabled else remote_access.disable()

    try:
        result = await asyncio.to_thread(apply)
    except remote_access.RemoteAccessError as error:
        raise HTTPException(409, str(error)) from None

    async def write(session):
        await log(
            session,
            "remote_access.change",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return result
