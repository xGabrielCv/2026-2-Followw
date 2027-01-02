"""Painel: outros aparelhos (só no ambiente local)."""

import asyncio
from ipaddress import ip_address
from typing import Literal

import qrcode
import qrcode.image.svg
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.requests import HTTPConnection

from api import autostart, remote_access, trial_devices
from api.core.config import settings
from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.seat_monitor.router import CourierDep

router = APIRouter()


def from_another_device(request: HTTPConnection) -> bool:
    """Veio de fora do próprio computador? Confere IP direto e cabeçalhos do proxy."""
    if request.client and request.client.host:
        try:
            if not ip_address(request.client.host).is_loopback:
                return True
        except ValueError:
            pass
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


def _local_only(request: Request) -> None:
    if settings.environment == "production":
        raise HTTPException(409, "Só existe no ambiente local.")
    # Quem está em outro aparelho não amplia o próprio acesso nem se desliga sem querer.
    if from_another_device(request):
        raise HTTPException(403, "Altere isto no próprio computador.")


def _qr(url: str) -> str:
    image = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage, border=2)
    return image.to_string(encoding="unicode")


async def _overview() -> dict:
    def read() -> dict:
        value = remote_access.status()
        value["qr"] = _qr(value["url"] + "/teste-aviso") if value["url"] else None
        value["qr_app"] = _qr(value["url"]) if value["url"] else None
        value["autostart"] = autostart.status()
        return value

    return await asyncio.to_thread(read) | {"trial_devices": trial_devices.count()}


@router.get("", dependencies=[auth.require_permission("owner")])
async def overview() -> dict:
    return await _overview()


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    allow_admin: bool = False
    port: int | None = Field(default=None, ge=1024, le=65535)
    hours: Literal[1, 8, 24, 168] | None = None
    new_link: bool = False


async def _audit(db, request: Request, action: str, detail: str) -> None:
    async def write(session):
        await log(session, action, detail=detail, actor=request.state.admin)

    await db.write(write)


@router.put("", dependencies=[auth.require_permission("owner")])
async def change(body: Change, request: Request, db: DatabaseDep) -> dict:
    _local_only(request)

    def apply() -> None:
        remote_access.save(allow_admin=body.allow_admin)
        if body.enabled:
            remote_access.enable(port=body.port, hours=body.hours, fresh=body.new_link)
        else:
            remote_access.disable()

    try:
        await asyncio.to_thread(apply)
    except remote_access.RemoteAccessError as error:
        raise HTTPException(409, str(error)) from None
    await _audit(db, request, "remote_access.change", body.model_dump_json())
    return await _overview()


class Admin(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allow_admin: bool


@router.put("/admin-access", dependencies=[auth.require_permission("owner")])
async def admin_access(body: Admin, request: Request, db: DatabaseDep) -> dict:
    _local_only(request)
    remote_access.save(allow_admin=body.allow_admin)
    await _audit(db, request, "remote_access.admin", body.model_dump_json())
    return await _overview()


class Autostart(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


@router.put("/autostart", dependencies=[auth.require_permission("owner")])
async def change_autostart(body: Autostart, request: Request, db: DatabaseDep) -> dict:
    _local_only(request)
    await asyncio.to_thread(autostart.change, body.enabled)
    await _audit(db, request, "remote_access.autostart", body.model_dump_json())
    return await _overview()


class Notify(BaseModel):
    model_config = ConfigDict(extra="forbid")
    delay: int = Field(default=0, ge=0, le=120)


@router.post("/notify", dependencies=[auth.require_permission("owner")])
async def notify(
    body: Notify, courier: CourierDep, request: Request, db: DatabaseDep
) -> dict:
    """Aviso de teste para os aparelhos que aceitaram receber."""
    if settings.environment == "production":
        raise HTTPException(409, "Só existe no ambiente local.")
    if not trial_devices.count():
        raise HTTPException(409, "Nenhum aparelho aceitou receber testes ainda.")
    message = {
        "title": "Teste do Followw",
        "body": "Se você está lendo isto, os avisos chegam neste aparelho.",
        "url": "/teste-aviso",
        "tag": "teste-aparelho",
    }
    await _audit(
        db,
        request,
        "remote_access.notify",
        f"{trial_devices.count()} aparelho(s); espera de {body.delay} s",
    )
    if body.delay:
        trial_devices.later(body.delay, lambda: trial_devices.notify(courier, message))
        return {"devices": trial_devices.count(), "scheduled": body.delay}
    return await trial_devices.notify(courier, message)


@router.delete("/devices", dependencies=[auth.require_permission("owner")])
async def forget_devices(request: Request, db: DatabaseDep) -> dict:
    count = trial_devices.count()
    trial_devices.clear()
    await _audit(db, request, "remote_access.devices_cleared", f"{count} aparelho(s)")
    return await _overview()
