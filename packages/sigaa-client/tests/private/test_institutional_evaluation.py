from datetime import date
from urllib.parse import parse_qs

import httpx
import pytest

from sigaa_client import SigaaClient, SigaaParseError
from sigaa_client.config import DASHBOARD_PATH, EVALUATION_LIST_PATH, SIGAA_BASE_URL

MENU = """
<form id="menu:form_menu_discente" action="/sigaa/portais/discente/discente.jsf">
  <input type="hidden" name="menu:form_menu_discente" value="menu:form_menu_discente">
  <input type="hidden" name="id" value="">
  <input type="hidden" name="jscook_action" value="">
  <input type="hidden" name="javax.faces.ViewState" value="VS1">
</form>
"""
LISTAGEM = """
<div id="conteudo">
  <h2><a>Portal Discente</a> &gt; Lista de Avaliações Institucionais</h2>
  <form id="form" action="/sigaa/avaliacao/calendario/lista.jsf">
    <input type="hidden" name="javax.faces.ViewState" value="VS-lista">
    <table class="formulario">
      <caption>Lista de Avaliações Institucionais</caption>
      <thead><tr>
        <td>Ano-Período</td><td>Formulário</td><td>Perfil Entrevistado</td>
        <td>Ensino à Distância</td><td>Período de Resposta</td><td></td>
      </tr></thead>
      <tbody>{rows}</tbody>
    </table>
  </form>
</div>
"""
LINHA = """
<tr>
  <td>2026.2</td><td>AVALIAÇÃO DOCENTE PELO DISCENTE</td>
  <td>DISCENTE DE GRADUAÇÃO</td><td>Não</td><td>19/11/2026 a 31/01/2027</td>
  <td><a id="form:responder" onclick="jsfcljs(f,{'form:responder':'form:responder','id':'123'},'');">
    <img title="Preencher Avaliação Institucional">
  </a></td>
</tr>
"""

JA_RESPONDIDA = LISTAGEM.format(rows=LINHA).replace(
    '<div id="conteudo">',
    '<div id="conteudo"><div id="painel-erros"><ul class="erros">'
    "<li>Avaliação Institucional já realizada.</li></ul></div>",
    1,
)

INTRO = """
<div id="conteudo">
  <h2>Avaliação Institucional</h2>
  <form id="intro" action="/sigaa/avaliacao/introDiscente.jsf">
    <input name="javax.faces.ViewState" value="VS-intro">
    <a onclick="jsfcljs(f,{'intro:abrir':'intro:abrir'},'');">Preencher Avaliação</a>
  </form>
</div>
"""


async def _check(pages, today=date(2026, 12, 11)):
    def respond(request):
        path, html = pages.pop(0)
        assert str(request.url) == SIGAA_BASE_URL + path
        if request.method == "POST":
            payload = parse_qs(request.content.decode())
            if path == DASHBOARD_PATH:
                assert (
                    "calendarioAvaliacaoInstitucionalBean.listar"
                    in payload["jscook_action"][0]
                )
            else:
                assert set(payload) == {
                    "form",
                    "form:responder",
                    "id",
                    "javax.faces.ViewState",
                }
                assert payload["javax.faces.ViewState"] == ["VS-lista"]
        return httpx.Response(200, text=html)

    async with SigaaClient(
        session_token="teste", transport=httpx.MockTransport(respond)
    ) as client:
        result = await client.institutional_evaluations.has_pending(today)
    assert not pages
    return result


def _list(rows=LINHA):
    return [(DASHBOARD_PATH, MENU), (DASHBOARD_PATH, LISTAGEM.format(rows=rows))]


@pytest.mark.parametrize("today", [date(2026, 11, 19), date(2027, 1, 31)])
async def test_confirma_na_introducao_inclusive_nos_limites_sem_abrir_questionario(
    today,
):
    assert await _check(_list() + [(EVALUATION_LIST_PATH, INTRO)], today)


@pytest.mark.parametrize("today", [date(2026, 11, 18), date(2027, 2, 1)])
async def test_fora_do_prazo_nao_abre_introducao(today):
    assert not await _check(_list(), today)


async def test_oculta_lista_vazia_respondida_ou_sem_acao():
    assert not await _check(_list(""))
    for html in (JA_RESPONDIDA, INTRO.replace("Preencher Avaliação", "Rever")):
        assert not await _check(_list() + [(EVALUATION_LIST_PATH, html)])


async def test_reabre_lista_apos_respondida_para_verificar_outra():
    listing = _list(LINHA + LINHA.replace("123", "456"))
    assert await _check(
        listing
        + [(EVALUATION_LIST_PATH, JA_RESPONDIDA)]
        + listing
        + [(EVALUATION_LIST_PATH, INTRO)]
    )


async def test_recusa_destino_alterado_antes_do_postback():
    pages = _list()
    pages[1] = (DASHBOARD_PATH, pages[1][1].replace(EVALUATION_LIST_PATH, "/outro"))
    with pytest.raises(SigaaParseError, match="Destino inesperado"):
        await _check(pages)
