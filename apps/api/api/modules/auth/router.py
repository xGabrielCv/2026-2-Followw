import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sigaa_client import (
    Credentials,
    LinkChoiceRequired,
    SigaaClient,
    SigaaError,
)

from api import test_account
from api.account import Account
from api.anonymous import UsageDep
from api.cookies import (
    clear_cookies,
    read_access_cookie,
    read_refresh_cookie,
    refresh_deadline,
)
from api.db.main import DatabaseDep
from api.errors import SIGAA_ERRORS
from api.flags import flags
from api.http_pool import borrowed_transport
from api.modules.auth.account import start_account
from api.modules.community.permissions import router as community_permissions_router
from api.rate_limit import limit_registration
from api.sigaa import SigaaConnection, SigaaConnectionDep

router = APIRouter()
_SIGAA_LOGOUT_TIMEOUT = 1.0
router.include_router(community_permissions_router)


class SigaaLoginRequest(BaseModel):
    registration: str = Field(pattern=r"^[0-9]{9}$")
    password: str = Field(min_length=6, max_length=64)
    link: str | None = Field(default=None, pattern=r"^[0-9]{1,12}$")


class LinkRequest(BaseModel):
    link: str | None = Field(default=None, pattern=r"^[0-9]{1,12}$")


class LinkOption(BaseModel):
    id: str
    kind: str
    registration: str | None
    description: str
    active: bool
    supported: bool


class LinkList(BaseModel):
    message: str
    links: list[LinkOption]


class LinkChoice(BaseModel):
    detail: LinkList


class LinkState(BaseModel):
    chosen: bool


LINK_RESPONSES = {409: {"model": LinkChoice, "description": "Escolha o vínculo."}}


def _choice(error: LinkChoiceRequired) -> JSONResponse:
    """Os vínculos vão só ao navegador de quem acabou de entrar; nada é guardado."""
    links = [
        LinkOption(
            **link.model_dump(),
            # o app lê as telas de aluno; vínculo de docente ainda não funciona
            supported=link.kind.casefold() == "discente",
        )
        for link in error.links
    ]
    body = LinkChoice(
        detail=LinkList(message="Escolha o vínculo para entrar.", links=links)
    )
    return JSONResponse(
        body.model_dump(), status_code=409, headers={"Cache-Control": "no-store"}
    )


async def _log_in(
    request: Request,
    response: Response,
    db: DatabaseDep,
    usage: UsageDep,
    credentials: Credentials,
    deadline: int | None = None,
) -> JSONResponse | None:
    # Login cria uma sessão nova no SIGAA, sem tela aberta a proteger: sem o bloqueio por aluno,
    # ele não segura uma conexão do PostgreSQL enquanto o SIGAA responde.
    connection = SigaaConnection(
        credentials,
        response=response,
        lock_session=False,
        credential_deadline=deadline,
    )
    try:
        await start_account(
            Account(connection, response=response),
            db,
            usage if request.headers.get("X-Followw-Metrics") == "1" else None,
        )
    except LinkChoiceRequired as error:
        # desligado no painel, segue como antes: o portal parou numa tela desconhecida
        if not (await db.read(flags))["multiple_links"]:
            raise
        return _choice(error)
    finally:
        await connection.aclose()
    return None


@router.post("/sigaa", responses=LINK_RESPONSES)
async def sigaa_login(
    request: Request,
    body: SigaaLoginRequest,
    response: Response,
    db: DatabaseDep,
    usage: UsageDep,
):
    await limit_registration(body.registration)
    if body.registration == test_account.REGISTRATION:
        enabled = (await db.read(flags))["test_account"]
        if not (enabled and test_account.available()):
            raise HTTPException(401, "Matrícula ou senha inválida.")
    credentials = Credentials(
        registration=body.registration, password=body.password, link=body.link
    )
    choice = await _log_in(request, response, db, usage, credentials)
    return choice or {"message": "Login successful"}


@router.get("/sigaa/link")
async def sigaa_link_state(request: Request) -> LinkState:
    """Se a sessão foi aberta escolhendo um vínculo, lido do cookie, sem ir ao SIGAA."""
    current = read_refresh_cookie(request)
    return LinkState(chosen=current is not None and current.link is not None)


@router.post("/sigaa/link", responses={**SIGAA_ERRORS, **LINK_RESPONSES})
async def sigaa_link(
    request: Request,
    body: LinkRequest,
    response: Response,
    db: DatabaseDep,
    usage: UsageDep,
):
    """Troca de vínculo sem pedir a senha de novo: sem `link`, devolve a lista."""
    current = read_refresh_cookie(request)
    if current is None:
        raise HTTPException(401, "Not authenticated")
    if not (await db.read(flags))["multiple_links"]:
        raise HTTPException(404, "Escolha de vínculo desligada.")
    await limit_registration(current.registration)
    credentials = current.model_copy(update={"link": body.link})
    # a troca não estende a sessão: vale o mesmo prazo do login original
    choice = await _log_in(
        request, response, db, usage, credentials, refresh_deadline(request)
    )
    return choice or {"message": "Link selected"}


@router.post(
    "/sigaa/refresh", status_code=status.HTTP_204_NO_CONTENT, responses=SIGAA_ERRORS
)
async def sigaa_refresh(
    request: Request,
    connection: SigaaConnectionDep,
    response: Response,
    db: DatabaseDep,
    usage: UsageDep,
) -> None:
    """Confere a sessão e renova o perfil guardado no cookie; o app chama ao abrir."""
    await start_account(
        Account(connection, response=response),
        db,
        usage if request.headers.get("X-Followw-Metrics") == "1" else None,
    )


@router.delete("/sigaa")
async def sigaa_logout(request: Request, response: Response):
    credentials = read_refresh_cookie(request)
    session_token = credentials and read_access_cookie(
        request, credentials.registration
    )
    if session_token is not None and not getattr(request.state, "rate_limited", False):
        try:
            async with (
                asyncio.timeout(_SIGAA_LOGOUT_TIMEOUT),
                SigaaClient(
                    session_token=session_token,
                    transport=test_account.transport(credentials.registration)
                    or borrowed_transport(),
                ) as client,
            ):
                await client.logout()
        except SigaaError, httpx.HTTPError, TimeoutError:
            pass

    clear_cookies(response)

    return {"message": "Logout successful"}
