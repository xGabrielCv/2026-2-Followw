import asyncio
from datetime import date

import pytest
from pydantic import SecretStr
from sigaa_client import Credentials, SigaaClient
from sqlalchemy import inspect, select

from api import session_lock
from api.anonymous import anonymous_key
from api.cookies import (
    ACCESS_COOKIE_NAME,
    PROFILE_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    decrypt_cookie,
)
from api.core.config import settings
from api.db.models import ActiveUser, SystemFlag
from api.modules.auth.account import periods

CREDENCIAIS = Credentials(registration="251000000", password=SecretStr("senha123"))
LOGIN = {"registration": "251000000", "password": "senha123"}


def test_logout_com_sigaa_lento_cancela_consulta_e_expira_os_cookies(
    client, cookies, ler_cookies, monkeypatch
):
    cancelled = False

    async def logout_lento(self):
        nonlocal cancelled
        try:
            await asyncio.Event().wait()
        finally:
            cancelled = True

    monkeypatch.setattr(SigaaClient, "logout", logout_lento)
    monkeypatch.setattr("api.modules.auth.router._SIGAA_LOGOUT_TIMEOUT", 0.01)
    client.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))
    response = client.delete("/auth/sigaa")
    assert cancelled
    assert response.status_code == 200
    assert _expirados(ler_cookies(response)) == {
        ACCESS_COOKIE_NAME,
        REFRESH_COOKIE_NAME,
        PROFILE_COOKIE_NAME,
    }


def test_login_guarda_o_perfil_no_cookie_e_nada_do_aluno_no_banco(
    client, sigaa, database
):
    response = client.post("/auth/sigaa", json=LOGIN)

    assert response.status_code == 200
    perfil = decrypt_cookie(PROFILE_COOKIE_NAME, response.cookies[PROFILE_COOKIE_NAME])
    assert perfil["login"] == "251000000"
    assert perfil["profile"]["name"] == "NOME DISCENTE"
    with database() as session:
        tabelas = set(inspect(session.get_bind()).get_table_names())
        # Nenhuma tabela guarda aluno: nem conta, nem vínculo com turma, nem frequência.
        assert not tabelas & {"users", "classroom_participants", "lesson_attendances"}
        valores = " ".join(
            str(row) for row in session.execute(select(ActiveUser)).all()
        )
    assert "251000000" not in valores


def test_login_conta_o_uso_com_uma_chave_anonima_por_periodo(client, sigaa, database):
    with database.begin() as session:
        session.add(SystemFlag(key="telemetry", enabled=True))
    client.headers["X-Followw-Metrics"] = "1"
    # três chaves aleatórias (dia, semana, mês), sem relação entre si nem com a matrícula
    client.headers["X-Followw-Usage"] = ",".join(["1" * 64, "2" * 64, "3" * 64])
    client.post("/auth/sigaa", json=LOGIN)
    client.post("/auth/sigaa", json=LOGIN)
    client.post("/auth/sigaa/refresh")

    with database() as session:
        linhas = session.execute(select(ActiveUser.period, ActiveUser.key)).all()
    dia = date(2026, 9, 22)
    assert sorted(period for period, _ in linhas) == sorted(periods(dia))
    # As chaves de dia, semana e mês não se ligam entre si.
    assert len({key for _, key in linhas}) == 3
    # cada período usa a sua chave aleatória; o segredo antigo do aparelho nem entra
    assert ("d:2026-09-22", anonymous_key("1" * 64, "active:d:2026-09-22")) in linhas
    assert ("w:2026-W39", anonymous_key("2" * 64, "active:w:2026-W39")) in linhas
    assert (
        "d:2026-09-22",
        anonymous_key("a" * 64, "active:d:2026-09-22"),
    ) not in linhas
    assert (
        "d:2026-09-22",
        anonymous_key("251000000", "active:d:2026-09-22"),
    ) not in linhas


def test_sem_chaves_de_uso_nada_e_contado(client, sigaa, database):
    client.headers["X-Followw-Metrics"] = "1"
    assert client.post("/auth/sigaa", json=LOGIN).status_code == 200
    with database() as session:
        assert session.scalar(select(ActiveUser)) is None


def test_login_rejeitado_nao_conta_uso(client, sigaa, database):
    sigaa.password = "different"
    assert client.post("/auth/sigaa", json=LOGIN).status_code == 401
    with database() as session:
        assert session.scalar(select(ActiveUser)) is None


def _expirados(jar) -> set[str]:
    """Nomes que a resposta mandou o navegador jogar fora."""
    return {
        nome
        for nome, morsel in jar.items()
        if morsel.value == "" and str(morsel["max-age"]) in ("0", "")
    }


def _payload(response, nome: str) -> dict:
    return decrypt_cookie(nome, response.cookies[nome])


@pytest.mark.parametrize(
    "body",
    [
        pytest.param({"registration": "251000000"}, id="sem-senha"),
        pytest.param({"password": "senha123"}, id="sem-matricula"),
        pytest.param({}, id="vazio"),
        pytest.param(
            {"registration": "25100000", "password": "senha123"}, id="matricula-8"
        ),
        pytest.param(
            {"registration": "2510000000", "password": "senha123"}, id="matricula-10"
        ),
        pytest.param(
            {"registration": "25100000000", "password": "senha123"}, id="matricula-11"
        ),
        pytest.param(
            {"registration": "25100000 ", "password": "senha123"}, id="matricula-espaco"
        ),
        pytest.param(
            {"registration": "２５１００００００", "password": "senha123"},
            id="matricula-digitos-unicode",
        ),
        pytest.param({"registration": "251000000", "password": "a" * 5}, id="senha-5"),
        pytest.param(
            {"registration": "251000000", "password": "a" * 65}, id="senha-65"
        ),
    ],
)
def test_login_com_campos_invalidos_e_422(client, body: dict):
    assert client.post("/auth/sigaa", json=body).status_code == 422


def test_login_aceita_senha_com_64_caracteres(client, sigaa):
    sigaa.password = "a" * 64
    response = client.post(
        "/auth/sigaa", json={"registration": "251000000", "password": "a" * 64}
    )
    assert response.status_code == 200


def test_login_guarda_a_sessao_e_as_credenciais(client, sigaa):
    response = client.post(
        "/auth/sigaa", json={"registration": "251000000", "password": "senha123"}
    )

    assert response.status_code == 200
    assert response.json() == {"message": "Login successful"}
    # A sessão do cookie é a do login, que também leu o perfil.
    assert _payload(response, ACCESS_COOKIE_NAME)["session_token"] == "app14~TOKEN1"
    assert sigaa.valid_tokens == {"app14~TOKEN1"}
    # O refresh guarda a credencial porque a sessão do SIGAA é curta e só o
    # relogin a renova — não há refresh token do lado deles.
    assert _payload(response, REFRESH_COOKIE_NAME)["registration"] == "251000000"


def test_login_com_senha_errada_e_401(client, sigaa):
    sigaa.password = "outra"

    response = client.post(
        "/auth/sigaa", json={"registration": "251000000", "password": "errada"}
    )

    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid credentials"
    assert ACCESS_COOKIE_NAME not in response.cookies


def test_login_com_sigaa_fora_do_ar_e_502(client, sigaa):
    sigaa.unavailable = True

    response = client.post(
        "/auth/sigaa", json={"registration": "251000000", "password": "senha123"}
    )

    assert response.status_code == 502
    assert response.json()["detail"] == "SIGAA is unavailable"


def test_login_com_cas_fora_do_esperado_e_502(client, sigaa):
    sigaa.mode = "sem_cookie"

    response = client.post(
        "/auth/sigaa", json={"registration": "251000000", "password": "senha123"}
    )

    assert response.status_code == 502
    assert response.json()["detail"] == "SIGAA is unavailable"


def test_logout_encerra_no_sigaa_e_apaga_os_cookies(
    client, sigaa, cookies, ler_cookies
):
    sigaa.valid_tokens.add("app14~VIVO")
    client.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))

    response = client.delete("/auth/sigaa")

    assert response.status_code == 200
    assert sigaa.logouts == 1
    assert "app14~VIVO" not in sigaa.valid_tokens
    assert _expirados(ler_cookies(response)) == {
        ACCESS_COOKIE_NAME,
        REFRESH_COOKIE_NAME,
        PROFILE_COOKIE_NAME,
    }


def test_logout_com_access_de_outra_conta_nao_encerra_a_sessao_dela(
    client, sigaa, cookies
):
    sigaa.valid_tokens.add("app14~DE-B")
    outra = Credentials(registration="252000000", password=SecretStr("outra"))
    client.cookies.update(
        {
            ACCESS_COOKIE_NAME: cookies(access="app14~DE-B", refresh=outra)[
                ACCESS_COOKIE_NAME
            ],
            REFRESH_COOKIE_NAME: cookies(refresh=CREDENCIAIS)[REFRESH_COOKIE_NAME],
        }
    )

    response = client.delete("/auth/sigaa")

    assert response.status_code == 200
    assert sigaa.logouts == 0
    assert "app14~DE-B" in sigaa.valid_tokens


def test_logout_sem_sessao_nao_chama_o_sigaa(client, sigaa):
    response = client.delete("/auth/sigaa")

    assert response.status_code == 200
    assert sigaa.logouts == 0


def test_logout_com_sigaa_fora_do_ar_ainda_desloga(client, sigaa, cookies, ler_cookies):
    """Falha na outra ponta não pode prender o usuário numa sessão morta aqui."""
    client.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))
    sigaa.unavailable = True

    response = client.delete("/auth/sigaa")

    assert response.status_code == 200
    assert ACCESS_COOKIE_NAME in _expirados(ler_cookies(response))


def test_refresh_com_access_token_valido_renova_o_perfil_sem_logar(
    client, sigaa, cookies, qstash
):
    sigaa.valid_tokens.add("app14~VIVO")
    client.cookies.update(cookies(access="app14~VIVO", refresh=CREDENCIAIS))

    response = client.post("/auth/sigaa/refresh")

    assert response.status_code == 204
    assert PROFILE_COOKIE_NAME in response.cookies
    assert sigaa.logins == 0
    # Nada sai para a fila: não há cache do aluno no servidor para revalidar.
    assert qstash.published == []


def test_refresh_sem_access_token_loga_e_renova_o_perfil(client, sigaa, cookies):
    client.cookies.update(cookies(refresh=CREDENCIAIS))

    response = client.post("/auth/sigaa/refresh")

    assert response.status_code == 204
    assert _payload(response, ACCESS_COOKIE_NAME)["session_token"] == "app14~TOKEN1"
    assert PROFILE_COOKIE_NAME in response.cookies
    assert sigaa.valid_tokens == {"app14~TOKEN1"}


def test_refresh_com_senha_trocada_desloga(client, sigaa, ler_cookies):
    client.post("/auth/sigaa", json=LOGIN)
    client.cookies.delete(ACCESS_COOKIE_NAME)
    sigaa.password = "senha-nova"

    response = client.post("/auth/sigaa/refresh")

    assert response.status_code == 401
    assert _expirados(ler_cookies(response)) == {
        ACCESS_COOKIE_NAME,
        REFRESH_COOKIE_NAME,
        PROFILE_COOKIE_NAME,
    }


def test_refresh_sem_sessao_e_401(client, sigaa):
    assert client.post("/auth/sigaa/refresh").status_code == 401
    assert sigaa.logins == 0


def test_refresh_com_sigaa_fora_do_ar_e_502(client, sigaa, cookies, ler_cookies):
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    sigaa.unavailable = True

    response = client.post("/auth/sigaa/refresh")

    assert response.status_code == 502
    assert "set-cookie" not in response.headers


def test_login_nao_ocupa_o_bloqueio_de_sessao(client, sigaa, monkeypatch):
    """Sessão nova não tem tela aberta a proteger; o bloqueio seguraria uma conexão do banco."""

    async def proibido(*_args, **_kwargs):
        raise AssertionError("o login não deve pedir o bloqueio de sessão")

    monkeypatch.setattr(settings, "session_lock_backend", "postgres")
    monkeypatch.setattr(session_lock, "acquire", proibido)

    assert client.post("/auth/sigaa", json=LOGIN).status_code == 200
