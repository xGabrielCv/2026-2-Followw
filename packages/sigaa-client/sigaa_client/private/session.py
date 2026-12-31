import asyncio
import inspect
from collections.abc import AsyncIterator, Awaitable, Callable, Collection
from contextlib import asynccontextmanager, suppress
from typing import Any
from urllib.parse import urlencode, urljoin

import httpx
from bs4 import BeautifulSoup, Tag

from ..config import (
    CAS_BASE_URL,
    CAS_LOGIN_URL,
    CAS_SERVICE_URL,
    DASHBOARD_PATH,
    LINK_CHOICE_PATH,
    LOGIN_LANDING_PATH,
    LOGON_NOTICE_PATH,
    LOGOUT_PATH,
    PIN_NODE_TIMEOUT,
    PORTAL_PATH,
    SESSION_COOKIE_NAME,
    SIGAA_BASE_URL,
    SIGAA_COOKIE_DOMAIN,
)
from ..exceptions import (
    AuthenticationFailed,
    LinkChoiceRequired,
    SessionExpired,
    SessionRenewed,
    SigaaParseError,
)
from ..models import AcademicLink, Credentials
from ..utils.jsf import build_submit
from ..utils.parsing import clean_text, lookup_key
from .links import LINKS_MARKER, parse_links

OnSessionRenewed = Callable[[str], None | Awaitable[None]]

_LOGON_NOTICE_CONTINUE = "Continuar >>"
# Só esta mensagem do CAS é senha errada; bloqueio, manutenção etc. são da origem.
_CAS_ERROR_SELECTOR = "#errors"
_CAS_INVALID_CREDENTIALS = "credenciais invalidas"

# Telas para onde o SIGAA joga quem chega sem sessão válida.
_CAS_LOGIN = httpx.URL(CAS_LOGIN_URL)
_SIGAA_LOGIN_HOSTS = (httpx.URL(SIGAA_BASE_URL).host, httpx.URL(CAS_SERVICE_URL).host)
_SIGAA_LOGIN_PATHS = ("/sigaa/logar.do", "/sigaa/verTelaLogin.do")
_LOGIN_HOSTS = (_CAS_LOGIN.host, *_SIGAA_LOGIN_HOSTS)
_CAS_SERVICE = httpx.URL(CAS_SERVICE_URL)
_SIGAA = httpx.URL(SIGAA_BASE_URL)

_MAX_STREAM_REDIRECTS = 5
_MAX_LOGIN_REDIRECTS = 20
_MAX_PROBE_REDIRECTS = 4
# Só o painel do discente autenticado tem este bloco.
_DASHBOARD_MARKER = 'id="perfil-docente"'


class Session:
    def __init__(
        self,
        http: httpx.AsyncClient,
        credentials: Credentials | None = None,
        session_token: str | None = None,
        on_session_renewed: OnSessionRenewed | None = None,
    ) -> None:
        self._http = http
        self._credentials = credentials
        self._on_session_renewed = on_session_renewed
        self._token: str | None = None
        self._lock = asyncio.Lock()
        # vínculos vistos no último login; vazio quando o SIGAA não pediu escolha
        self.links: list[AcademicLink] = []

        if session_token is not None:
            self._store_token(session_token)

    @property
    def token(self) -> str | None:
        return self._token

    async def authenticate(self) -> str:
        if self._token is not None:
            return self._token

        async with self._lock:
            if self._token is not None:
                return self._token
            return await self._login()

    async def request(
        self,
        method: str,
        url: str,
        *,
        retry_on_renewal: bool = True,
        allow_renewal: bool = True,
        allow_redirect_response: bool = False,
        **kwargs: Any,
    ) -> httpx.Response:
        stale_token = await self.authenticate()

        response = await self._http.request(method, url, **kwargs)
        if not _is_unauthenticated(response):
            if not (allow_redirect_response and response.is_redirect):
                response.raise_for_status()
            return response

        await self._restore(stale_token, allow_renewal)
        # POSTs e leituras que dependem da turma aberta perdem seu estado no relogin.
        if method.upper() not in ("GET", "HEAD") or not retry_on_renewal:
            raise SessionRenewed("Refaça a operação com o estado da nova sessão.")

        response = await self._http.request(method, url, **kwargs)
        if _is_unauthenticated(response):
            raise SessionExpired(
                "Sessão continua inválida logo após o relogin — "
                f"o SIGAA devolveu {response.url}."
            )

        response.raise_for_status()
        return response

    @asynccontextmanager
    async def stream(
        self,
        method: str,
        url: str,
        *,
        allowed_hosts: Collection[str],
        allow_renewal: bool,
        **kwargs: Any,
    ) -> AsyncIterator[httpx.Response]:
        """Segue redirecionamentos só para `allowed_hosts`, validando cada destino."""
        stale_token = await self.authenticate()
        request = self._http.build_request(method, url, **kwargs)
        for _ in range(_MAX_STREAM_REDIRECTS + 1):
            response = await self._http.send(
                request, stream=True, follow_redirects=False
            )
            try:
                if not _is_unauthenticated(response) and not response.is_redirect:
                    response.raise_for_status()
                    yield response
                    return
            finally:
                await response.aclose()
            if _is_unauthenticated(response):
                await self._restore(stale_token, allow_renewal)
                raise SessionRenewed("Refaça a operação com o estado da nova sessão.")
            request = _redirect(response, allowed_hosts)
        raise SigaaParseError("Resposta excedeu o limite de redirecionamentos.")

    async def get(self, url: str, **kwargs: Any) -> httpx.Response:
        return await self.request("GET", url, **kwargs)

    async def post(self, url: str, **kwargs: Any) -> httpx.Response:
        return await self.request("POST", url, **kwargs)

    async def logout(self) -> None:
        if self._token is None:
            return
        try:
            response = await self._http.get(LOGOUT_PATH)
            response.raise_for_status()
        finally:
            self._token = None
            self._http.cookies.clear()

    async def _restore(self, stale_token: str, allow_renewal: bool) -> None:
        if not allow_renewal:
            raise SessionExpired("Sessão expirou novamente durante a recuperação.")
        await self._renew(stale_token=stale_token)

    async def _renew(self, stale_token: str | None) -> str:
        async with self._lock:
            if self._token is not None and self._token != stale_token:
                # A resposta atrasada da sessão morta pode ter trazido um cookie anônimo
                # por cima do novo: volta só o da sessão renovada.
                self._drop_session_cookies()
                self._store_token(self._token)
                return self._token
            if self._credentials is None:
                raise SessionExpired(
                    "Sessão expirada e o client foi construído sem credenciais "
                    "— não há como reautenticar."
                )
            token = await self._login()
            await self._notify(token)
            return token

    async def _login(self) -> str:
        if self._credentials is None:
            raise SessionExpired("Não há credenciais para iniciar outra sessão.")

        self._http.cookies.clear()
        self._token = None

        service = urlencode({"service": CAS_SERVICE_URL})
        try:
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(self._pin_node())
                page = await self._http.get(f"{CAS_LOGIN_URL}?{service}")
                page.raise_for_status()
        except ExceptionGroup as group:
            raise group.exceptions[0] from None

        action, payload = _build_login_payload(
            page.text,
            base_url=str(page.url),
            registration=self._credentials.registration,
            password=self._credentials.password.get_secret_value(),
        )

        response = await self._follow_login(
            self._http.build_request("POST", action, data=payload)
        )

        token = self._read_token_from_jar()
        if token is None:
            raise SigaaParseError(
                "Login aceito pelo CAS, mas o SIGAA não devolveu o cookie "
                f"{SESSION_COOKIE_NAME} (fim do fluxo em {_bare_path(response.url)})."
            )

        self._token = token
        return token

    async def _pin_node(self) -> None:
        """Fixa o nó do SIGAA antes de validar o ticket, senão a validação cai
        num nó e a sessão em outro, que pede um novo ticket (~1,3 s cada).

        O balanceador só marca o nó (`appNN~` no JSESSIONID) na segunda visita.
        """
        # Só otimização: se falhar, o login segue sem o nó fixado.
        with suppress(httpx.HTTPError, TimeoutError):
            async with asyncio.timeout(PIN_NODE_TIMEOUT):
                for _ in range(2):
                    await self._http.get(PORTAL_PATH, follow_redirects=False)
                    token = self._read_token_from_jar()
                    if token and "~" in token:
                        break

    async def _choose_link(self, page: httpx.Response) -> httpx.Response:
        links = self.links = parse_links(page.text)
        wanted = self._credentials.link if self._credentials else None
        chosen = (
            links[0]
            if wanted is None and len(links) == 1
            else next((link for link in links if link.id == wanted), None)
        )
        if chosen is None:
            raise LinkChoiceRequired(links)
        url = page.url.join(chosen.path)
        if not _is_sigaa_page(url, LINK_CHOICE_PATH):
            raise SigaaParseError("Destino do vínculo não permitido.")
        return await self._follow_login(
            self._http.build_request("GET", url), choosing=True
        )

    async def _follow_login(
        self, request: httpx.Request, *, choosing: bool = False
    ) -> httpx.Response:
        """Segue o login até o redirecionamento para o painel, sem baixá-lo."""
        for _ in range(_MAX_LOGIN_REDIRECTS + 1):
            response = await self._http.send(request, follow_redirects=False)
            if not response.is_redirect:
                response.raise_for_status()
                if response.url.host == _CAS_LOGIN.host:
                    raise _cas_error(response.text)
                break
            target = _redirect(response, _LOGIN_HOSTS)
            url = _login_shortcut(target.url, origin=response.request.url)
            if _is_sigaa_page(url, DASHBOARD_PATH):
                if _is_sigaa_page(response.url, PORTAL_PATH):
                    return response
                break
            request = (
                target if url == target.url else self._http.build_request("GET", url)
            )
        else:
            raise SigaaParseError("Login excedeu o limite de redirecionamentos.")

        if not response.is_redirect and LINKS_MARKER in response.text:
            if choosing:
                raise SigaaParseError("O SIGAA não aceitou o vínculo escolhido.")
            return await self._choose_link(response)
        if (
            not response.is_redirect
            and _is_sigaa_page(response.url, DASHBOARD_PATH)
            and _DASHBOARD_MARKER in response.text
        ):
            return response
        # Um aviso ou um redirecionamento direto pode vir com um JSESSIONID anônimo.
        if _is_unauthenticated(response) or not await self._session_opened():
            # Aviso de logon que segura o portal: só "Continuar >>", nunca "não mostrar mais".
            notice = _logon_notice_request(self._http, response)
            if notice is not None:
                await self._http.send(notice, follow_redirects=False)
                if await self._session_opened():
                    return response
            raise SigaaParseError(
                f"Login aceito pelo CAS, mas o SIGAA parou em {_bare_path(response.url)}."
            )
        return response

    async def _session_opened(self) -> bool:
        """Logado, o SIGAA chega ao painel; sem sessão, à tela de login."""
        return await self._portal_leads_to_dashboard() or await self._dashboard_opens()

    async def _portal_leads_to_dashboard(self) -> bool:
        # O portal pode passar pela página inicial antes do painel.
        request = self._http.build_request("GET", PORTAL_PATH)
        for _ in range(_MAX_PROBE_REDIRECTS):
            response = await self._http.send(request, follow_redirects=False)
            if not response.is_redirect:
                response.raise_for_status()
                return False
            target = _redirect(response, _LOGIN_HOSTS)
            url = _login_shortcut(target.url, origin=response.url)
            if _is_sigaa_page(url, DASHBOARD_PATH):
                return True
            if _is_unauthenticated(response):
                return False
            request = (
                target if url == target.url else self._http.build_request("GET", url)
            )
        return False

    async def _dashboard_opens(self) -> bool:
        """Segunda prova, para contas em que o portal para antes (ex.: vários vínculos)."""
        page = await self._http.get(DASHBOARD_PATH, follow_redirects=False)
        return page.is_success and _DASHBOARD_MARKER in page.text

    def _store_token(self, token: str) -> None:
        self._token = token
        self._http.cookies.set(
            SESSION_COOKIE_NAME, token, domain=SIGAA_COOKIE_DOMAIN, path="/"
        )

    def _drop_session_cookies(self) -> None:
        # O SIGAA pode gravar o cookie em `/` ou em `/sigaa`; o mais específico sai primeiro.
        jar = self._http.cookies.jar
        for cookie in [c for c in jar if c.name == SESSION_COOKIE_NAME]:
            jar.clear(cookie.domain, cookie.path, cookie.name)

    def _read_token_from_jar(self) -> str | None:
        # O jar filtra pelo destino e envia primeiro o cookie de caminho mais específico.
        request = self._http.build_request("GET", DASHBOARD_PATH)
        for part in request.headers.get("cookie", "").split(";"):
            name, _, value = part.strip().partition("=")
            if name == SESSION_COOKIE_NAME:
                return value or None
        return None

    async def _notify(self, token: str) -> None:
        if self._on_session_renewed is None:
            return
        result = self._on_session_renewed(token)
        if inspect.isawaitable(result):
            await result


def _is_unauthenticated(response: httpx.Response) -> bool:
    url = (response.next_request or response.request).url
    path = _bare_path(url)
    if url.host == _CAS_LOGIN.host:
        return path == _CAS_LOGIN.path
    return url.host in _SIGAA_LOGIN_HOSTS and path in _SIGAA_LOGIN_PATHS


def _redirect(
    response: httpx.Response, allowed_hosts: Collection[str]
) -> httpx.Request:
    request = response.next_request
    if request is None:
        raise SigaaParseError("Redirecionamento sem destino.")
    # 307/308 após POST reenviariam o formulário para outro servidor.
    if request.method != "GET":
        raise SigaaParseError("Redirecionamento incompatível com o método.")
    url = request.url
    if (
        url.scheme != "https"
        or url.host not in allowed_hosts
        or url.port is not None
        or url.userinfo
    ):
        raise SigaaParseError(f"Destino de redirecionamento não permitido: {url.host}.")
    return request


def _login_shortcut(url: httpx.URL, origin: httpx.URL) -> httpx.URL:
    """Pula saltos do login que só repassam, sem mudar o destino final."""
    # 301 permanente: o navegador também guarda e vai direto ao SIGAA.
    if url.host == _CAS_SERVICE.host:
        url = url.copy_with(host=_SIGAA.host)
    # A página inicial só repassa ao portal; com parâmetros, ou vinda do portal, segue.
    if (
        _is_sigaa_page(url, LOGIN_LANDING_PATH)
        and not url.query
        and not _is_sigaa_page(origin, PORTAL_PATH)
    ):
        return _SIGAA.join(PORTAL_PATH)
    return url


def _logon_notice_request(
    http: httpx.AsyncClient, response: httpx.Response
) -> httpx.Request | None:
    """Se o SIGAA parou num aviso de logon, o pedido que clica em `Continuar >>`."""
    if not _is_sigaa_page(response.url, LOGON_NOTICE_PATH):
        return None
    soup = BeautifulSoup(response.text, "lxml")
    button = soup.find(
        "input", attrs={"type": "submit", "value": _LOGON_NOTICE_CONTINUE}
    )
    form = button.find_parent("form") if isinstance(button, Tag) else None
    if not isinstance(form, Tag):
        return None
    action, payload = build_submit(form, {}, _LOGON_NOTICE_CONTINUE)
    # o formulário só pode voltar para o próprio aviso, nunca para outro endereço
    if not _is_sigaa_page(httpx.URL(action), LOGON_NOTICE_PATH):
        return None
    return http.build_request("POST", action, data=payload)


def _bare_path(url: httpx.URL) -> str:
    return url.path.partition(";jsessionid=")[0]


def _is_sigaa_page(url: httpx.URL, path: str) -> bool:
    return url.host == _SIGAA.host and _bare_path(url) == path


def _cas_error(html: str) -> AuthenticationFailed | SigaaParseError:
    error = BeautifulSoup(html, "lxml").select_one(_CAS_ERROR_SELECTOR)
    message = clean_text(error) if error else None
    if message and _CAS_INVALID_CREDENTIALS in lookup_key(message):
        return AuthenticationFailed("Matrícula ou senha inválida.")
    return SigaaParseError(
        f"O CAS não liberou o login: {message or 'tela sem mensagem'}."
    )


def _build_login_payload(
    html: str, base_url: str, registration: str, password: str
) -> tuple[str, dict[str, str]]:
    form = BeautifulSoup(html, "lxml").find("form")
    if form is None:
        raise SigaaParseError("Formulário de login não encontrado na tela do CAS.")

    payload: dict[str, str] = {}
    has_user = has_password = False

    for field in form.find_all("input"):
        name = field.get("name")
        if not name:
            continue
        kind = (field.get("type") or "text").lower()
        if kind == "password":
            payload[name] = password
            has_password = True
        elif kind == "text":
            payload[name] = registration
            has_user = True
        else:
            payload[name] = field.get("value", "")

    if not (has_user and has_password):
        raise SigaaParseError(
            "Campos de usuário/senha não encontrados no form do CAS "
            "— layout provavelmente mudou."
        )

    action = urljoin(base_url, form.get("action") or base_url)
    if not action.startswith(f"{CAS_BASE_URL}/"):
        raise SigaaParseError(f"Form do CAS envia as credenciais para fora: {action}.")
    return action, payload
