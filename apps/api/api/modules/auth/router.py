import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sigaa_client import (
    AcademicLink,
    Credentials,
    LinkChoiceRequired,
    SigaaClient,
    SigaaError,
    SigaaParseError,
)

from api import test_account
from api.account import Account
from api.anonymous import UsageDep
from api.cache import NoStore
from api.cookies import (
    LINK_COOKIE_NAME,
    clear_cookies,
    link_switchable,
    read_access_cookie,
    read_link_cookie,
    read_refresh_cookie,
    refresh_deadline,
    session_owner,
    set_link_cookie,
    set_refresh_cookie,
)
from api.db.main import DatabaseDep
from api.errors import SIGAA_ERRORS
from api.flags import flags
from api.http_pool import borrowed_transport
from api.link_config import LinkConfig, read_link_config
from api.modules.auth.account import start_account
from api.modules.community.permissions import router as community_permissions_router
from api.rate_limit import limit_registration
from api.sigaa import SigaaConnection, SigaaConnectionDep

router = APIRouter(dependencies=[NoStore])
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
    switchable: bool


LINK_RESPONSES = {409: {"model": LinkChoice, "description": "Escolha o vínculo."}}


def _supported(link: AcademicLink) -> bool:
    # o app lê as telas de aluno; vínculo de docente ainda não funciona
    return link.kind.casefold() == "discente"


def _offered(links: list[AcademicLink], config: LinkConfig) -> list[AcademicLink]:
    """Os vínculos mostrados, conforme o painel; sem sobrar nenhum, mostra todos."""
    shown = [
        link
        for link in links
        if (_supported(link) or not config.hide_unsupported)
        and (link.active or not config.hide_inactive)
    ]
    return shown or links


def _usable(links: list[AcademicLink], config: LinkConfig) -> list[AcademicLink]:
    return [
        link
        for link in links
        if _supported(link) and (link.active or not config.hide_inactive)
    ]


def _choice(offered: list[AcademicLink], message: str = "") -> JSONResponse:
    """Os vínculos vão só ao navegador de quem acabou de entrar; nada é guardado."""
    links = [
        LinkOption(**link.model_dump(), supported=_supported(link)) for link in offered
    ]
    body = LinkChoice(
        detail=LinkList(
            message=message or "Escolha o vínculo para entrar.", links=links
        )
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
    *,
    auto: bool = True,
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
            raise SigaaParseError(str(error)) from error
        config = await db.read(read_link_config)
        usable = [link for link in _usable(error.links, config) if link.active]
        if auto and credentials.link is None:
            # o vínculo lembrado neste aparelho ou o único que dá para usar
            link = None
            if config.remember_days:
                remembered = read_link_cookie(request, credentials.registration)
                link = next((i.id for i in usable if i.id == remembered), None)
            if link is None and config.auto_single and len(usable) == 1:
                link = usable[0].id
            if link is not None:
                chosen = credentials.model_copy(update={"link": link})
                return await _log_in(
                    request, response, db, usage, chosen, deadline, auto=False
                )
        return _choice(_offered(error.links, config), config.message)
    finally:
        await connection.aclose()
    if credentials.link is not None:
        config = await db.read(read_link_config)
        usable = _usable(connection.links, config)
        set_refresh_cookie(
            response, credentials, expires_at=deadline, switchable=len(usable) > 1
        )
        if config.remember_days:
            set_link_cookie(
                response,
                credentials.registration,
                credentials.link,
                config.remember_days,
            )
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
async def sigaa_link_state(request: Request, db: DatabaseDep) -> LinkState:
    """Se há outro vínculo para trocar, lido do cookie, sem ir ao SIGAA."""
    current = read_refresh_cookie(request)
    if current is None or current.link is None or not link_switchable(request):
        return LinkState(switchable=False)
    enabled = (await db.read(flags))["multiple_links"]
    allowed = (await db.read(read_link_config)).allow_switch
    return LinkState(switchable=enabled and allowed)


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
    enabled = (await db.read(flags))["multiple_links"]
    if not (enabled and (await db.read(read_link_config)).allow_switch):
        raise HTTPException(404, "Troca de vínculo desligada.")
    await limit_registration(current.registration)
    credentials = current.model_copy(update={"link": body.link})
    # a troca não estende a sessão: vale o mesmo prazo do login original
    choice = await _log_in(
        request,
        response,
        db,
        usage,
        credentials,
        refresh_deadline(request),
        auto=False,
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
        request, session_owner(credentials)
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
    # sair de propósito também esquece o vínculo lembrado
    if LINK_COOKIE_NAME in request.cookies:
        response.delete_cookie(LINK_COOKIE_NAME)

    return {"message": "Logout successful"}
