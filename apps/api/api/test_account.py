"""Conta de teste com dois vínculos, para experimentar a escolha sem uma conta real.

Um SIGAA de mentira responde dentro do processo: nada sai para a internet, nada vai ao banco e o
perfil não tem dado de ninguém. Só existe fora de produção e com a opção ligada no painel.
"""

import httpx
from sigaa_client.config import (
    CAS_BASE_URL,
    CLASSROOMS_PATH,
    DASHBOARD_PATH,
    LINK_CHOICE_PATH,
    LINKS_PATH,
    LOGOUT_PATH,
    PORTAL_PATH,
    SIGAA_BASE_URL,
)

from api.core.config import settings

REGISTRATION = "000000000"
PASSWORD = "teste123"

# número na tela -> (matrícula, curso, nível, situação)
_LINKS = {
    "1": ("000000001", "ENGENHARIA DE TESTE/FCTE - Bacharelado", "GRADUAÇÃO", "Ativo"),
    "2": ("000000002", "MESTRADO EM TESTE/FCTE - Mestrado", "MESTRADO", "Ativo"),
}
_LOGIN = (
    '<form action="/sso-server/login?service=x" method="post">'
    '<input type="text" name="username"/><input type="password" name="password"/></form>'
)


def available() -> bool:
    return settings.environment != "production"


def _links_page() -> str:
    rows = "".join(
        f'<tr class="linhaPar"><td><a href="{LINK_CHOICE_PATH}?dispatch=escolher&vinculo={number}">'
        f"<img/></a></td><td>Discente</td><td>{registration}</td><td>Curso: {course}</td></tr>"
        for number, (registration, course, _, _) in _LINKS.items()
    )
    return f'<table class="listagem tabela-selecao-vinculo"><caption>Ativos</caption><tbody>{rows}</tbody></table>'


def _dashboard(number: str) -> str:
    registration, course, level, _ = _LINKS[number]
    return f"""<div id="perfil-docente"><div class="info-docente"><p class="nome">CONTA DE TESTE</p></div>
    <table><tr><td>Matrícula:</td><td>{registration}</td></tr><tr><td>Curso:</td><td>{course}</td></tr>
    <tr><td>Nível:</td><td>{level}</td></tr><tr><td>Entrada:</td><td>2026.1</td></tr></table></div>
    {_MENU}"""


_MENU = (
    '<form id="menu:form_menu_discente" name="menu:form_menu_discente" action="/sigaa/teste/menu">'
    '<input type="hidden" name="menu:form_menu_discente" value="menu:form_menu_discente"/>'
    '<input type="hidden" name="id" value="0"/>'
    '<input type="hidden" name="jscook_action" value=""/>'
    '<input type="hidden" name="javax.faces.ViewState" value="teste"/></form>'
)


def _pdf(title: str) -> bytes:
    """Um PDF mínimo de uma página, montado na hora para a conta de teste."""
    text = f"BT /F1 18 Tf 60 760 Td ({title} - CONTA DE TESTE) Tj ET".encode("latin-1")
    objects = [
        b"<</Type/Catalog/Pages 2 0 R>>",
        b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
        (
            b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R"
            b"/Resources<</Font<</F1 5 0 R>>>>>>"
        ),
        b"<</Length %d>>stream\n%s\nendstream" % (len(text), text),
        b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj%s endobj\n" % (number, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (
        len(objects) + 1,
        start,
    )
    return bytes(out)


def _report(title: str, registration: str) -> str:
    return (
        f'<html><body><div id="relatorio-container"><h3>{title}</h3>'
        f"<p>Matrícula: {registration}</p><table><tr><th>Componente</th><th>Situação</th></tr>"
        "<tr><td>TEST0001 - DISCIPLINA DE TESTE</td><td>MATRICULADO</td></tr></table>"
        "<p>Documento fictício da conta de teste.</p></div></body></html>"
    )


def _menu_item(request: httpx.Request, number: str) -> httpx.Response:
    action = dict(httpx.QueryParams(request.content.decode())).get("jscook_action", "")
    registration = _LINKS[number][0]
    if "atestadoMatricula" in action:
        return httpx.Response(200, text=_report("Atestado de Matrícula", registration))
    if "relatorioNotasAluno" in action or "Notas" in action:
        return httpx.Response(
            200, text=_report("Relatório de Notas do(a) Aluno(a)", registration)
        )
    if "Carteira" in action:
        return httpx.Response(200, content=_pdf("Carteirinha estudantil"))
    if "historico" in action:
        return httpx.Response(200, content=_pdf("Historico academico"))
    return httpx.Response(503, text="Tela sem dados na conta de teste.")


def _go(url: str, token: str | None = None) -> httpx.Response:
    headers = {"location": url}
    if token:
        headers["set-cookie"] = f"JSESSIONID={token}; Path=/"
    return httpx.Response(302, headers=headers)


def _fake_sigaa(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if str(request.url).startswith(CAS_BASE_URL):
        if request.method == "GET":
            return httpx.Response(200, text=_LOGIN)
        sent = dict(httpx.QueryParams(request.content.decode()))
        if sent.get("password") != PASSWORD:
            return httpx.Response(
                200, text=_LOGIN + '<p id="errors">Credenciais inválidas.</p>'
            )
        return _go(f"{SIGAA_BASE_URL}/sigaa/login/cas?ticket=teste")
    if path == "/sigaa/login/cas":
        return _go(LINKS_PATH, "teste-0")
    cookie = request.headers.get("cookie", "")
    token = cookie.partition("JSESSIONID=")[2].partition(";")[0]
    number = token.removeprefix("teste-")
    if not token.startswith("teste-"):
        return _go(f"{SIGAA_BASE_URL}/sigaa/verTelaLogin.do")
    if path == LOGOUT_PATH.partition("?")[0]:
        return httpx.Response(200, text="Saiu")
    if path == LINKS_PATH:
        return httpx.Response(200, text=_links_page())
    if path == LINK_CHOICE_PATH:
        chosen = request.url.params.get("vinculo", "")
        if chosen not in _LINKS:
            return httpx.Response(404)
        return _go(DASHBOARD_PATH, f"teste-{chosen}")
    if number not in _LINKS:
        return _go(LINKS_PATH)
    if path == PORTAL_PATH:
        return _go(DASHBOARD_PATH)
    if path == DASHBOARD_PATH and request.method == "GET":
        return httpx.Response(200, text=_dashboard(number))
    if path == "/sigaa/teste/menu" and request.method == "POST":
        return _menu_item(request, number)
    if path == CLASSROOMS_PATH:
        return httpx.Response(200, text='<table class="listagem"></table>')
    return httpx.Response(503, text="Tela sem dados na conta de teste.")


def transport(registration: str) -> httpx.AsyncBaseTransport | None:
    """O transporte de mentira, só para a conta de teste e nunca em produção."""
    if registration != REGISTRATION or not available():
        return None
    return httpx.MockTransport(_fake_sigaa)
