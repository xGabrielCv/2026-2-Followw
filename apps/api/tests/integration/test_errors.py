import httpx
import pytest
from sigaa_client import (
    AuthenticationFailed,
    DocumentUnavailable,
    SessionExpired,
    SigaaParseError,
)

from api.errors import _document_reason


@pytest.mark.parametrize(
    "error,status",
    [
        (AuthenticationFailed(), 401),
        (SessionExpired(), 502),
        (SigaaParseError("layout mudou"), 502),
        (httpx.ReadTimeout("fora"), 502),
    ],
)
def test_erros_do_sigaa_sao_traduzidos_num_lugar_so(probe_app, error, status):
    async def falha():
        raise error

    response = probe_app(falha).get("/probe")

    assert response.status_code == status
    # Só a credencial recusada apaga a sessão guardada nos cookies.
    assert ("set-cookie" in response.headers) == (status == 401)


@pytest.mark.parametrize(
    ("mensagem", "motivo"),
    [
        ("Somente discentes com vínculo ativo podem emitir.", "enrollment_restriction"),
        ("Você não está matriculado em nenhuma turma.", "not_enrolled"),
        ("Há pendências na biblioteca.", "pending_requirements"),
        ("Serviço temporariamente indisponível.", "temporarily_unavailable"),
        ("Fulano de Tal, 251000000", "unavailable"),
    ],
)
def test_motivo_do_documento_recusado_vem_de_lista_fechada(mensagem, motivo):
    assert _document_reason(DocumentUnavailable(mensagem)) == f"document_{motivo}"


@pytest.mark.parametrize(
    "consulta", ["unit=a%00b", "q=x&unit=%00", "q=%00"], ids=["unit", "só nulo", "q"]
)
def test_caractere_que_o_banco_nao_guarda_e_entrada_invalida(client, consulta):
    response = client.get(f"/public/courses?{consulta}")

    assert response.status_code in (200, 422)
    assert response.status_code == 422 or "unit" not in consulta


def test_falha_do_banco_que_nao_e_do_valor_continua_erro_interno(probe_app):
    from sqlalchemy.exc import OperationalError

    async def falha():
        raise OperationalError("SELECT 1", {}, ConnectionError("fora"))

    with pytest.raises(OperationalError):
        probe_app(falha).get("/probe")
