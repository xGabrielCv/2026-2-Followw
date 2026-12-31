import re
from urllib.parse import urljoin, urlsplit

import httpx
from bs4 import BeautifulSoup, Tag

from ..config import (
    DASHBOARD_PATH,
    PORTAL_PATH,
    PROFILE_EDIT_PATH,
    SIGAA_BASE_URL,
    SIGAA_CHARSET,
)
from ..exceptions import SigaaParseError
from ..utils.jsf import build_submit, link_params, read_viewstate
from ..utils.parsing import clean_text, photo_url
from .session import Session

_BIO = "descricaoPessoal"
_PASSWORD = "senha"
_PHOTO = "alterarFoto"
_CONFIRMATION = "inputHiddenOpcaoExibir"
_PASSWORD_ONLY = "2"
_RESET = "checkBoxReprovacoesNoMesmoComponenteConsideradas"
_SUCCESS = "Perfil atualizado com sucesso!"
_ENTITY_RE = re.compile(r"&#(\d+);")


async def _read(session: Session) -> Tag:
    page = await session.get(PROFILE_EDIT_PATH)
    return _form(page.text)


def _form(html: str) -> Tag:
    soup = BeautifulSoup(html, "lxml")
    field = soup.find("textarea", attrs={"name": _BIO})
    form = field.find_parent("form") if field else None
    if not isinstance(form, Tag):
        raise SigaaParseError("Formulário de edição de perfil ausente.")
    action = urljoin(SIGAA_BASE_URL, str(form.get("action", "")))
    if action != SIGAA_BASE_URL + PROFILE_EDIT_PATH:
        raise SigaaParseError("Destino inesperado no formulário de perfil.")
    read_viewstate(form)
    return form


def _photo(form: Tag) -> str | None:
    image = form.find("img", id="fotoPerfil")
    if image is None or not image.get("src"):
        raise SigaaParseError("Imagem de perfil ausente na tela de edição.")
    return photo_url(str(image["src"]))


def _payload(form: Tag, password: str, bio: str) -> dict[str, str]:
    _, payload = build_submit(form, {_PASSWORD: password, _BIO: bio}, "Gravar perfil")
    for field in form.find_all("textarea"):
        if field.get("name") and field.get("name") != _BIO:
            payload[str(field["name"])] = field.get_text()
    payload[_CONFIRMATION] = _PASSWORD_ONLY
    payload.pop(_RESET, None)
    payload.pop(_PHOTO, None)
    payload["tipoenviofoto"] = "on"
    return payload


def _encoded(value: str) -> bytes:
    """O que não cabe em ISO-8859-1 (emojis) vai como referência numérica."""
    return value.encode(SIGAA_CHARSET, "xmlcharrefreplace")


def _decoded(value: str) -> str:
    """Desfaz só as referências que `_encoded` cria: o resto foi a pessoa quem digitou."""

    def replace(match: re.Match[str]) -> str:
        code = int(match[1])
        if 255 < code <= 0x10FFFF and not (0xD800 <= code <= 0xDFFF):
            return chr(code)
        return match[0]

    return _ENTITY_RE.sub(replace, value)


async def _post(
    session: Session, payload: dict[str, str], photo: bytes | None
) -> httpx.Response:
    # O formulário multipart do SIGAA é ISO-8859-1: em UTF-8 os acentos se corrompem.
    files: list[tuple[str, tuple[str | None, bytes] | tuple[str, bytes, str]]] = [
        (name, (None, _encoded(value))) for name, value in payload.items()
    ]
    if photo is not None:
        files.append((_PHOTO, ("perfil.jpg", photo, "image/jpeg")))
    return await session.post(
        PROFILE_EDIT_PATH,
        files=files,
        follow_redirects=False,
        allow_redirect_response=True,
    )


async def _confirm(session: Session, response: httpx.Response) -> bool:
    if response.is_redirect:
        target = urlsplit(
            urljoin(str(response.url), response.headers.get("location", ""))
        )
        path = target.path
        if (
            path not in {DASHBOARD_PATH, PORTAL_PATH, PROFILE_EDIT_PATH}
            or target._replace(query="", fragment="").geturl() != SIGAA_BASE_URL + path
        ):
            raise SigaaParseError("Redirecionamento inesperado após editar perfil.")
        response = await session.get(path)
    soup = BeautifulSoup(response.text, "lxml")
    error_node = soup.select_one(".erros, .erro, .errors")
    if error_node:
        raise SigaaParseError("O SIGAA recusou a alteração do perfil.")
    return any(
        clean_text(item) == _SUCCESS
        for item in soup.select("#painel-erros .info, ul.info li, .mensagem-sucesso")
    )


async def _stage_removal(session: Session, form: Tag, password: str, bio: str) -> Tag:
    link = form.find("a", id="btnExcluirFoto")
    params = link_params(link) if isinstance(link, Tag) else {}
    if set(params) != {"btnExcluirFoto", "idFotoRemovida"}:
        raise SigaaParseError("Ação de remoção de foto ausente.")
    payload = _payload(form, password, bio)
    button = form.find("input", attrs={"type": "submit", "value": "Gravar perfil"})
    payload.pop(str(button["name"]))
    payload.update(params)
    response = await _post(session, payload, None)
    if response.is_redirect:
        raise SigaaParseError("O SIGAA não abriu a remoção da foto.")
    # A exclusão fica só na resposta; persiste ao gravar o perfil a partir dela.
    staged = _form(response.text)
    if _photo(staged) is not None:
        raise SigaaParseError("O SIGAA não confirmou a remoção da foto.")
    return staged


async def update_profile(
    session: Session,
    *,
    password: str,
    bio: str | None = None,
    photo: bytes | None = None,
    remove_photo: bool = False,
) -> tuple[str | None, str | None]:
    if remove_photo and (photo is not None or bio is not None):
        raise ValueError("A remoção da foto deve ser uma operação separada.")
    form = await _read(session)
    previous_photo = _photo(form)
    original_bio = form.find("textarea", attrs={"name": _BIO}).get_text()
    if remove_photo:
        if previous_photo is None:
            return None, _decoded(original_bio) or None
        form = await _stage_removal(session, form, password, original_bio)
    elif photo is None and bio is None:
        return previous_photo, _decoded(original_bio) or None

    payload = _payload(form, password, original_bio if bio is None else bio)
    delivery_error = None
    try:
        confirmed = await _confirm(session, await _post(session, payload, photo))
    except (
        httpx.ReadTimeout,
        httpx.ReadError,
        httpx.RemoteProtocolError,
        httpx.HTTPStatusError,
    ) as error:
        if (
            isinstance(error, httpx.HTTPStatusError)
            and error.response.status_code < 500
        ):
            raise
        # O POST pode ter gravado mesmo sem uma resposta utilizável.
        delivery_error = error
        confirmed = False

    try:
        current = await _read(session)
        current_photo = _photo(current)
        saved_bio = current.find("textarea", attrs={"name": _BIO}).get_text()
    except SigaaParseError, httpx.HTTPError:
        if delivery_error is not None:
            raise delivery_error from None
        raise

    if remove_photo:
        photo_ok = current_photo is None
    else:
        photo_ok = photo is None or (
            current_photo is not None and (confirmed or current_photo != previous_photo)
        )
    # Com a confirmação perdida, a bio codificada só prova a gravação se ela mudou.
    bio_ok = (
        bio is None
        or saved_bio == bio
        or (
            saved_bio == _encoded(bio).decode(SIGAA_CHARSET)
            and (confirmed or saved_bio != original_bio)
        )
    )
    if photo_ok and bio_ok:
        return current_photo, (_decoded(saved_bio) if bio is None else bio) or None
    if delivery_error is not None:
        raise delivery_error
    if remove_photo:
        raise SigaaParseError("O SIGAA não confirmou a remoção da foto.")
    raise SigaaParseError(
        "O SIGAA não confirmou a atualização do perfil; "
        "releia o perfil antes de tentar novamente."
    )
