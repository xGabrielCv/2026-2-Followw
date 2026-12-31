import asyncio
import time
from collections.abc import AsyncGenerator
from contextlib import suppress
from typing import Annotated
from weakref import WeakValueDictionary

import httpx
from fastapi import Depends, HTTPException, Request, Response, status
from sigaa_client import Credentials, SigaaClient, SigaaError, SigaaPublicClient
from sqlalchemy.exc import TimeoutError as SQLAlchemyTimeoutError

from api import session_lock, test_account
from api.cookies import (
    read_access_cookie,
    read_refresh_cookie,
    refresh_deadline,
    session_owner,
    set_access_cookie,
    set_refresh_cookie,
)
from api.core.config import settings
from api.http_pool import borrowed_transport
from api.logger import event, operation

# O SIGAA guarda na sessão a turma aberta: duas requisições do mesmo aluno ao mesmo tempo
# misturariam as telas. Cada aluno usa a sessão uma requisição por vez.
_SESSION_LOCKS: WeakValueDictionary[
    tuple[asyncio.AbstractEventLoop, str], asyncio.Lock
] = WeakValueDictionary()
# Uma requisição presa não segura as outras para sempre.
_LOCK_TIMEOUT = 90


class SigaaConnection:
    """Abre um único `SigaaClient`, e só quando alguém precisa do SIGAA.

    Sem `session_token`, abrir o client já loga. Com `response`, é a conexão da
    requisição: abrir o client renova os cookies. Quem cria a conexão a fecha.
    """

    def __init__(
        self,
        credentials: Credentials,
        session_token: str | None = None,
        *,
        response: Response | None = None,
        credential_deadline: int | None = None,
        lock_session: bool | None = None,
        keep_credentials: bool = False,
    ) -> None:
        self.credentials = credentials
        # o refresh_token do navegador já vale: regravá-lo poderia desfazer uma troca de vínculo
        self._keep_credentials = keep_credentials
        self.links: list = []
        self._session_token = session_token
        self._response = response
        self._lock_session = (
            response is not None if lock_session is None else lock_session
        )
        self._client: SigaaClient | None = None
        self._lock: asyncio.Lock | None = None
        self._shared_lock: session_lock.HeldLock | None = None
        self._credential_deadline = credential_deadline

    @property
    def registration(self) -> str:
        return self.credentials.registration

    @property
    def authenticated(self) -> bool:
        """Há um access_token, lido do cookie ou criado nesta conexão."""
        return self._session_token is not None

    async def client(self) -> SigaaClient:
        if self._client is None:
            await self._acquire()
            try:
                client = SigaaClient(
                    credentials=self.credentials,
                    session_token=self._session_token,
                    on_session_renewed=self._renew,
                    transport=test_account.transport(self.registration)
                    or borrowed_transport(),
                )
            except BaseException:
                try:
                    await self._release_shared()
                finally:
                    self._release()
                raise
            try:
                with operation("sigaa.connect", reused_session=self.authenticated):
                    token = self._session_token or await client.authenticate()
            except BaseException:
                await self._close_client(client)
                raise
            self._client = client
            self.links = client.links
            self._renew(token)
        return self._client

    async def aclose(self, *, logout: bool = False) -> None:
        """Fecha o client; com `logout`, encerra antes a sessão no SIGAA."""
        client, self._client = self._client, None
        if client is None:
            return
        try:
            if logout:
                with suppress(SigaaError, httpx.HTTPError), operation("sigaa.logout"):
                    await client.logout()
        finally:
            await self._close_client(client)

    async def _close_client(self, client: SigaaClient) -> None:
        try:
            await client.aclose()
        finally:
            try:
                await self._release_shared()
            finally:
                self._release()

    async def _acquire(self) -> None:
        # Só a sessão do navegador (ou renovação explícita da conta) é serializada; os jobs logam isolados.
        if not self._lock_session or self._lock is not None:
            return
        key = (asyncio.get_running_loop(), self.registration)
        lock = _SESSION_LOCKS.get(key)
        if lock is None:
            lock = _SESSION_LOCKS[key] = asyncio.Lock()
        started = time.monotonic()
        try:
            await asyncio.wait_for(lock.acquire(), _LOCK_TIMEOUT)
            if settings.session_lock_backend == "postgres":
                # Entre workers: o lock do banco é da conexão (cai com o processo) e tem o mesmo prazo total.
                remaining = max(0.1, _LOCK_TIMEOUT - (time.monotonic() - started))
                try:
                    self._shared_lock = await session_lock.acquire(
                        self.registration, remaining
                    )
                except BaseException:
                    lock.release()
                    raise
        except TimeoutError, OSError, SQLAlchemyTimeoutError:
            event("sigaa.session_lock_timeout")
            raise HTTPException(
                status_code=503,
                detail="Sessão SIGAA ocupada. Tente novamente em instantes.",
                headers={"Retry-After": "5", "Cache-Control": "no-store"},
            ) from None
        self._lock = lock

    async def _release_shared(self) -> None:
        held, self._shared_lock = self._shared_lock, None
        if held is not None:
            await held.release()

    def _release(self) -> None:
        lock, self._lock = self._lock, None
        if lock is not None and lock.locked():
            lock.release()

    def _renew(self, token: str) -> None:
        self._session_token = token
        # Se a chamada ao SIGAA falhar, o handler do erro descarta estes cookies.
        if self._response is not None:
            if not self._keep_credentials:
                set_refresh_cookie(
                    self._response,
                    self.credentials,
                    expires_at=self._credential_deadline,
                )
            set_access_cookie(self._response, token, session_owner(self.credentials))


async def get_optional_sigaa_connection(
    request: Request, response: Response
) -> AsyncGenerator[SigaaConnection | None]:
    credentials = read_refresh_cookie(request)
    if credentials is None:
        yield None
        return

    connection = SigaaConnection(
        credentials,
        read_access_cookie(request, session_owner(credentials)),
        response=response,
        credential_deadline=refresh_deadline(request),
        # Só o login grava as credenciais. Uma resposta atrasada que as regravasse desfaria o logout
        # feito enquanto ela ainda estava a caminho.
        keep_credentials=True,
    )
    try:
        yield connection
    finally:
        await connection.aclose()


OptionalSigaaConnectionDep = Annotated[
    SigaaConnection | None, Depends(get_optional_sigaa_connection)
]


async def get_sigaa_connection(
    connection: OptionalSigaaConnectionDep,
) -> SigaaConnection:
    if connection is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated"
        )
    return connection


SigaaConnectionDep = Annotated[SigaaConnection, Depends(get_sigaa_connection)]


async def get_sigaa_client(connection: SigaaConnectionDep) -> SigaaClient:
    return await connection.client()


SigaaClientDep = Annotated[SigaaClient, Depends(get_sigaa_client)]


async def get_sigaa_public_client() -> AsyncGenerator[SigaaPublicClient]:
    async with SigaaPublicClient(transport=borrowed_transport()) as client:
        yield client


SigaaPublicClientDep = Annotated[SigaaPublicClient, Depends(get_sigaa_public_client)]
