import asyncio

import httpx
from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, Field
from sigaa_client import Credentials, SigaaClient, SigaaError

from api.account import Account
from api.anonymous import UsageDep
from api.cookies import clear_cookies, read_access_cookie, read_refresh_cookie
from api.db.main import DatabaseDep
from api.errors import SIGAA_ERRORS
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


@router.post("/sigaa")
async def sigaa_login(
    request: Request,
    body: SigaaLoginRequest,
    response: Response,
    db: DatabaseDep,
    usage: UsageDep,
):
    await limit_registration(body.registration)
    credentials = Credentials(registration=body.registration, password=body.password)
    # Login cria uma sessão nova no SIGAA, sem tela aberta a proteger: sem o bloqueio por aluno,
    # ele não segura uma conexão do PostgreSQL enquanto o SIGAA responde.
    connection = SigaaConnection(credentials, response=response, lock_session=False)
    try:
        await start_account(
            Account(connection, response=response),
            db,
            usage if request.headers.get("X-Followw-Metrics") == "1" else None,
        )
    finally:
        await connection.aclose()

    return {"message": "Login successful"}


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
                    session_token=session_token, transport=borrowed_transport()
                ) as client,
            ):
                await client.logout()
        except SigaaError, httpx.HTTPError, TimeoutError:
            pass

    clear_cookies(response)

    return {"message": "Logout successful"}
