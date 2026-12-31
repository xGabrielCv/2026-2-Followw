import asyncio
from unittest.mock import AsyncMock

import httpx
import pytest
from joserfc import jwt
from joserfc.jwe import JWERegistry
from joserfc.jwk import OctKey
from pydantic import SecretStr
from sigaa_client import Credentials, SessionExpired, SigaaError

from api.cookies import (
    ACCESS_COOKIE_NAME,
    PROFILE_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    decrypt_cookie,
)
from api.core.config import settings
from api.sigaa import SigaaClientDep, SigaaPublicClientDep

CREDENCIAIS = Credentials(registration="251000000", password=SecretStr("senha123"))


async def test_cancelar_limpeza_do_lock_compartilhado_libera_lock_local(monkeypatch):
    from api.sigaa import SigaaConnection

    connection = SigaaConnection(CREDENCIAIS)
    connection._lock = asyncio.Lock()
    await connection._lock.acquire()
    local = connection._lock
    connection._client = AsyncMock()
    monkeypatch.setattr(
        connection, "_release_shared", AsyncMock(side_effect=asyncio.CancelledError)
    )
    with pytest.raises(asyncio.CancelledError):
        await connection.aclose()
    assert not local.locked()


async def test_falha_ao_fechar_http_nao_prende_sessao(monkeypatch):
    from api.sigaa import SigaaConnection

    connection = SigaaConnection(CREDENCIAIS)
    connection._lock = asyncio.Lock()
    await connection._lock.acquire()
    local = connection._lock
    connection._client = AsyncMock()
    connection._client.aclose.side_effect = RuntimeError("Falha sintética")
    shared = AsyncMock()
    monkeypatch.setattr(connection, "_release_shared", shared)
    with pytest.raises(RuntimeError):
        await connection.aclose()
    shared.assert_awaited_once()
    assert not local.locked()


async def test_timeout_do_bloqueio_nao_abre_client_nem_libera_lock_alheio(monkeypatch):
    from fastapi import HTTPException, Response

    from api.sigaa import _SESSION_LOCKS, SigaaConnection

    lock = asyncio.Lock()
    await lock.acquire()
    _SESSION_LOCKS[(asyncio.get_running_loop(), CREDENCIAIS.registration)] = lock
    constructor = AsyncMock()
    monkeypatch.setattr("api.sigaa.SigaaClient", constructor)
    monkeypatch.setattr("api.sigaa._LOCK_TIMEOUT", 0.01)
    connection = SigaaConnection(CREDENCIAIS, response=Response())
    try:
        with pytest.raises(HTTPException) as error:
            await connection.client()
        assert error.value.status_code == 503
        constructor.assert_not_called()
        await connection.aclose()
        assert lock.locked()
    finally:
        lock.release()


async def test_duas_conexoes_da_mesma_conta_aguardam_liberacao():
    from fastapi import Response

    from api.sigaa import SigaaConnection

    first = SigaaConnection(CREDENCIAIS, response=Response())
    second = SigaaConnection(CREDENCIAIS, response=Response())
    await first._acquire()
    waiting = asyncio.create_task(second._acquire())
    await asyncio.sleep(0)
    assert not waiting.done()
    first._release()
    await asyncio.wait_for(waiting, 1)
    assert second._lock is not None
    second._release()


async def _sonda(client: SigaaClientDep):
    perfil = await client.profile.get_profile()
    return {"registration": perfil.registration, "session_token": client.session_token}


@pytest.fixture
def sonda(probe_app):
    return probe_app(_sonda)


def _access(response: httpx.Response) -> str | None:
    """O JSESSIONID que a resposta devolveu dentro do cookie de acesso."""
    token = response.cookies.get(ACCESS_COOKIE_NAME)
    if token is None:
        return None
    return decrypt_cookie(ACCESS_COOKIE_NAME, token)["session_token"]


def test_sem_refresh_cookie_e_401(sonda, sigaa):
    response = sonda.get("/probe")

    assert response.status_code == 401
    assert response.json()["detail"] == "Not authenticated"
    assert sigaa.logins == 0


def test_refresh_cookie_de_outra_chave_e_401(sonda, sigaa):
    """Sem isso, um cookie forjado viraria 500 em vez de pedir login."""
    forjado = jwt.encode(
        {"alg": "dir", "enc": "A256GCM"},
        {"registration": "251000000", "password": "senha123"},
        OctKey.generate_key(256),
        registry=JWERegistry(),
    )

    sonda.cookies.update({REFRESH_COOKIE_NAME: forjado})
    response = sonda.get("/probe")

    assert response.status_code == 401
    assert sigaa.logins == 0


def test_sem_access_cookie_autentica_e_grava_o_token(sonda, sigaa, cookies):
    sonda.cookies.update(cookies(refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 200
    assert response.json()["registration"] == "251000000"
    assert sigaa.logins == 1
    assert _access(response) == "app14~TOKEN1"


def test_access_cookie_vivo_nao_passa_pelo_cas(sonda, sigaa, cookies):
    sigaa.valid_tokens.add("app14~VIVO")

    sonda.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 200
    assert response.json()["session_token"] == "app14~VIVO"
    assert sigaa.logins == 0


def test_access_de_outra_conta_e_descartado_e_reloga_com_o_refresh(
    sonda, sigaa, cookies
):
    """Refresh de A com access de B não pode ler o SIGAA na sessão de B."""
    sigaa.valid_tokens.add("app14~DE-B")
    outra = Credentials(registration="252000000", password=SecretStr("outra"))
    sonda.cookies.update(
        {
            ACCESS_COOKIE_NAME: cookies(access="app14~DE-B", refresh=outra)[
                ACCESS_COOKIE_NAME
            ],
            REFRESH_COOKIE_NAME: cookies(refresh=CREDENCIAIS)[REFRESH_COOKIE_NAME],
        }
    )
    response = sonda.get("/probe")

    assert response.status_code == 200
    assert response.json()["session_token"] == "app14~TOKEN1"
    assert sigaa.logins == 1
    token = decrypt_cookie(ACCESS_COOKIE_NAME, response.cookies[ACCESS_COOKIE_NAME])
    assert token["registration"] == CREDENCIAIS.registration


def test_troca_de_curso_reaproveita_o_access_do_login_antigo(sonda, sigaa, cookies):
    """O access fica preso ao login no CAS, não à matrícula nova do perfil."""
    sigaa.profile = sigaa.profile.replace("<td>251000000</td>", "<td>252000000</td>")
    sonda.cookies.update(cookies(refresh=CREDENCIAIS))

    primeira = sonda.get("/probe")
    segunda = sonda.get("/probe")

    assert primeira.json()["registration"] == "252000000"
    assert segunda.json()["session_token"] == "app14~TOKEN1"
    assert sigaa.logins == 1


def test_sessao_morta_reloga_e_reescreve_o_access_cookie(sonda, sigaa, cookies):
    """O relogin acontece no meio da requisição: quem grava o cookie novo é o
    callback `on_session_renewed`, não o `authenticate()` da entrada."""
    sonda.cookies.update(cookies(access="app14~MORTO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 200
    assert sigaa.logins == 1
    assert _access(response) == "app14~TOKEN1"


def test_sessao_renovada_nao_repete_os_cookies(sonda, sigaa, cookies):
    sonda.cookies.update(cookies(access="app14~MORTO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    nomes = [
        header.split("=", 1)[0] for header in response.headers.get_list("set-cookie")
    ]
    assert nomes == [ACCESS_COOKIE_NAME]
    assert _access(response) == "app14~TOKEN1"


def test_credenciais_recusadas_viram_401_e_apagam_os_cookies(
    sonda, sigaa, cookies, ler_cookies
):
    sigaa.password = "outra"

    sonda.cookies.update(cookies(access="app14~MORTO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid credentials"
    jar = ler_cookies(response)
    assert {nome: jar[nome].value for nome in jar} == {
        ACCESS_COOKIE_NAME: "",
        REFRESH_COOKIE_NAME: "",
        PROFILE_COOKIE_NAME: "",
    }
    assert jar[REFRESH_COOKIE_NAME]["max-age"] == "0"


def test_sessao_irrecuperavel_vira_502_sem_apagar_os_cookies(
    probe_app, sigaa, cookies, ler_cookies
):
    """A senha ainda vale: uma falha de sessão não pode deslogar o usuário."""

    async def falha(client: SigaaClientDep):
        raise SessionExpired("contexto perdido")

    sonda = probe_app(falha)
    sonda.cookies.update(cookies(refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    # 401 faria o front encerrar a sessão.
    assert response.status_code == 502
    assert REFRESH_COOKIE_NAME not in ler_cookies(response)


def test_sigaa_fora_do_ar_vira_502(sonda, sigaa, cookies):
    sigaa.unavailable = True

    sonda.cookies.update(cookies(refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 502
    assert response.json()["detail"] == "SIGAA is unavailable"


def test_cas_sem_jsessionid_vira_502(sonda, sigaa, cookies):
    """Mudança de layout do CAS não pode ser confundida com senha errada."""
    sigaa.mode = "sem_cookie"

    sonda.cookies.update(cookies(refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 502
    assert response.json()["detail"] == "SIGAA is unavailable"


def test_so_o_acesso_e_renovado_a_cada_requisicao(sonda, sigaa, cookies, ler_cookies):
    """As credenciais ficam como o login as gravou: o prazo delas não desliza, e uma
    resposta que chega depois do logout não as traz de volta."""
    sigaa.valid_tokens.add("app14~VIVO")

    sonda.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    jar = ler_cookies(response)
    assert jar[ACCESS_COOKIE_NAME]["max-age"] == str(
        settings.access_token_expire_minutes * 60
    )
    assert _access(response) == "app14~VIVO"
    assert REFRESH_COOKIE_NAME not in jar


def test_erro_do_sigaa_nao_renova_os_cookies(sonda, sigaa, cookies):
    sigaa.unavailable = True

    sonda.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))
    response = sonda.get("/probe")

    assert response.status_code == 502
    assert "set-cookie" not in response.headers


async def _sonda_publica(client: SigaaPublicClientDep):
    return {"ok": client is not None}


async def _sonda_publica_que_falha(client: SigaaPublicClientDep):
    raise SigaaError("o SIGAA recusou os filtros")


def test_client_publico_nao_exige_sessao(probe_app, sigaa):
    response = probe_app(_sonda_publica).get("/probe")

    assert response.status_code == 200
    assert sigaa.logins == 0


def test_erro_do_sigaa_na_rota_publica_vira_502(probe_app, sigaa):
    """A dependência é um gerador: o erro da rota volta para ela no `yield`."""
    response = probe_app(_sonda_publica_que_falha).get("/probe")

    assert response.status_code == 502
    assert response.json()["detail"] == "SIGAA is unavailable"


async def test_esgotamento_do_pool_de_locks_postgres_retorna_503_e_nao_500(monkeypatch):
    from fastapi import HTTPException, Response
    from sqlalchemy.exc import TimeoutError as SQLAlchemyTimeoutError

    from api import session_lock
    from api.sigaa import _SESSION_LOCKS, SigaaConnection

    async def pool_cheio(*_args, **_kwargs):
        raise SQLAlchemyTimeoutError("QueuePool limit reached")

    monkeypatch.setattr(settings, "session_lock_backend", "postgres")
    monkeypatch.setattr(session_lock, "acquire", pool_cheio)
    connection = SigaaConnection(CREDENCIAIS, response=Response())
    with pytest.raises(HTTPException) as error:
        await connection.client()
    assert error.value.status_code == 503
    assert error.value.headers["Retry-After"] == "5"
    assert error.value.headers["Cache-Control"] == "no-store"
    lock = _SESSION_LOCKS.get((asyncio.get_running_loop(), CREDENCIAIS.registration))
    assert lock is None or not lock.locked()


async def test_transporte_compartilhado_isola_cookies_entre_alunos_e_nao_recria_ssl(
    sigaa, monkeypatch
):
    import ssl

    from fastapi import Response

    from api.sigaa import SigaaConnection

    criacoes_ssl = 0
    original_ssl = ssl.create_default_context

    def contando_ssl(*args, **kwargs):
        nonlocal criacoes_ssl
        criacoes_ssl += 1
        return original_ssl(*args, **kwargs)

    monkeypatch.setattr(ssl, "create_default_context", contando_ssl)
    sigaa.valid_tokens.update({"app14~ALUNO-A", "app14~ALUNO-B"})
    cred_b = Credentials(registration="252000000", password=SecretStr("senha123"))

    conn_a = SigaaConnection(CREDENCIAIS, "app14~ALUNO-A", response=Response())
    conn_b = SigaaConnection(cred_b, "app14~ALUNO-B", response=Response())
    try:
        client_a = await conn_a.client()
        client_b = await conn_b.client()
        await client_a.profile.get_profile()
        await client_b.profile.get_profile()
        assert client_a._http.cookies.get("JSESSIONID") == "app14~ALUNO-A"
        assert client_b._http.cookies.get("JSESSIONID") == "app14~ALUNO-B"
    finally:
        await conn_a.aclose()
        await conn_b.aclose()

    # Uma terceira conexão na mesma worker reutiliza o contexto TLS já carregado.
    antes = criacoes_ssl
    conn_c = SigaaConnection(CREDENCIAIS, "app14~ALUNO-A", response=Response())
    try:
        client_c = await conn_c.client()
        await client_c.profile.get_profile()
    finally:
        await conn_c.aclose()
    assert criacoes_ssl == antes


async def test_extrato_ru_sem_cache_respeita_bloqueio_da_sessao_do_aluno(monkeypatch):
    from fastapi import HTTPException
    from starlette.requests import Request

    from api.modules.me.router import get_statement
    from api.sigaa import _SESSION_LOCKS, SigaaConnection

    lock = asyncio.Lock()
    await lock.acquire()
    _SESSION_LOCKS[(asyncio.get_running_loop(), CREDENCIAIS.registration)] = lock
    monkeypatch.setattr("api.sigaa._LOCK_TIMEOUT", 0.02)
    scope = {
        "type": "http",
        "method": "GET",
        "path": "/me/ru-statement",
        "headers": [(b"cache-control", b"no-cache")],
    }
    try:
        with pytest.raises(HTTPException) as error:
            await get_statement(Request(scope), SigaaConnection(CREDENCIAIS))
        assert error.value.status_code == 503
    finally:
        lock.release()
