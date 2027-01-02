import asyncio
from urllib.parse import urlsplit

import httpx
from bs4 import BeautifulSoup, Tag

from ..config import DASHBOARD_PATH, SIGAA_BASE_URL
from ..exceptions import (
    DocumentUnavailable,
    MissingProfilePhoto,
    SessionRenewed,
    SigaaParseError,
)
from ..models import Transcript
from ..utils.jsf import build_menu_action, read_viewstate
from ..utils.parsing import clean_text, lookup_key
from .grades import GRADES_MENU_ACTION, GRADES_REPORT_TITLE
from .printable import printable_html
from .session import Session
from .transcript import parse_completed_subjects, parse_transcript

_MENU_FORM_ID = "menu:form_menu_discente"
_CERTIFICATE_MENU_ACTION = (
    "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.atestadoMatriculaUnb }"
)
_CERTIFICATE_TITLE = "Atestado de Matrícula"
_STUDENT_CARD_MENU_ACTION = (
    "menu_form_menu_discente_discente_menu:A]"
    "#{ portalDiscente.emitiCarteiraEstudantilUnb }"
)
_TRANSCRIPT_MENU_ACTION = (
    "menu_form_menu_discente_discente_menu:A]#{ portalDiscente.historico }"
)
_PDF_HEADER = b"%PDF-"
_MISSING_PHOTO = "nao possui foto"


class Documents:
    def __init__(self, session: Session) -> None:
        self._session = session

    async def get_student_card_pdf(self) -> bytes:
        """PDF original da carteirinha estudantil do usuário autenticado."""
        return await download_student_card_pdf(self._session)

    async def get_transcript_pdf(self) -> bytes:
        """PDF original do histórico acadêmico do usuário autenticado."""
        return await _download_pdf(
            self._session, _TRANSCRIPT_MENU_ACTION, "do histórico acadêmico"
        )

    async def get_enrollment_certificate_html(self, registration: str) -> str:
        """Atestado de matrícula, pronto para o navegador mostrar e imprimir."""
        return await _open_report(
            self._session, _CERTIFICATE_MENU_ACTION, _CERTIFICATE_TITLE, registration
        )

    async def get_grades_html(self, registration: str) -> str:
        """Relatório de notas, pronto para o navegador mostrar e imprimir."""
        return await _open_report(
            self._session, GRADES_MENU_ACTION, GRADES_REPORT_TITLE, registration
        )

    async def get_transcript(self, registration: str) -> Transcript:
        """Currículo e componentes do histórico; levanta `SigaaParseError` se for de outra matrícula."""
        return await asyncio.to_thread(
            parse_transcript, await self.get_transcript_pdf(), registration
        )

    async def get_completed_subjects(self, registration: str) -> set[str]:
        """Códigos CUMP do histórico; levanta `SigaaParseError` se for de outra matrícula."""
        return await asyncio.to_thread(
            parse_completed_subjects, await self.get_transcript_pdf(), registration
        )


async def download_student_card_pdf(session: Session) -> bytes:
    """Compartilhado com o RU, que lê o QR code da carteirinha."""
    return await _download_pdf(
        session, _STUDENT_CARD_MENU_ACTION, "da carteirinha estudantil"
    )


_MAX_PDF_BYTES = 15 * 1024 * 1024


async def _download_pdf(session: Session, menu_action: str, document: str) -> bytes:
    """Baixa o PDF de um item do menu do discente com limite de tamanho."""
    allowed_host = urlsplit(SIGAA_BASE_URL).hostname or ""

    async def fetch(allow_renewal: bool) -> bytes:
        page = await session.get(DASHBOARD_PATH, allow_renewal=allow_renewal)
        soup = BeautifulSoup(page.text, "lxml")
        form = soup.find("form", id=_MENU_FORM_ID)
        if not isinstance(form, Tag):
            raise SigaaParseError("Menu do discente não encontrado no portal.")
        read_viewstate(form)
        action, payload = build_menu_action(form, menu_action)
        chunks = bytearray()
        async with session.stream(
            "POST",
            action,
            data=payload,
            allowed_hosts=(allowed_host,),
            allow_renewal=allow_renewal,
        ) as response:
            async for chunk in response.aiter_bytes():
                chunks.extend(chunk)
                if len(chunks) > _MAX_PDF_BYTES:
                    raise SigaaParseError(f"PDF {document} excede o limite esperado.")
        return bytes(chunks)

    try:
        content = await fetch(allow_renewal=True)
    except SessionRenewed:
        content = await fetch(allow_renewal=False)

    # O PDF pode vir com bytes antes do cabeçalho, o que a especificação tolera.
    if _PDF_HEADER not in content[:1024]:
        # Ex.: carteirinha sem foto no perfil volta ao portal com o motivo.
        soup = BeautifulSoup(content, "lxml")
        if messages := [clean_text(item) for item in soup.select("ul.erros li")]:
            message = " ".join(messages)
            if _MISSING_PHOTO in lookup_key(message):
                raise MissingProfilePhoto(message)
            raise DocumentUnavailable(message)
        raise SigaaParseError(f"PDF {document} não recebido do SIGAA.")
    return content


async def _open_report(
    session: Session, menu_action: str, title: str, registration: str
) -> str:
    response = await _open_item(session, menu_action)
    return await asyncio.to_thread(_to_printable, response.text, title, registration)


def _to_printable(page: str, title: str, registration: str) -> str:
    soup = BeautifulSoup(page, "lxml")
    if messages := [
        text for item in soup.select("ul.erros li") if (text := clean_text(item))
    ]:
        raise DocumentUnavailable(" ".join(messages))
    if lookup_key(title) not in {
        lookup_key(clean_text(heading)) for heading in soup.find_all("h3")
    }:
        raise SigaaParseError(f"Relatório `{title}` não recebido do SIGAA.")
    return printable_html(soup, registration)


async def _open_item(session: Session, menu_action: str) -> httpx.Response:
    """Abre um item do menu do discente, com uma retentativa pós-relogin."""
    try:
        return await _post_menu(session, menu_action, allow_renewal=True)
    except SessionRenewed:
        return await _post_menu(session, menu_action, allow_renewal=False)


async def _post_menu(
    session: Session, menu_action: str, *, allow_renewal: bool
) -> httpx.Response:
    page = await session.get(DASHBOARD_PATH, allow_renewal=allow_renewal)
    soup = BeautifulSoup(page.text, "lxml")

    form = soup.find("form", id=_MENU_FORM_ID)
    if not isinstance(form, Tag):
        raise SigaaParseError("Menu do discente não encontrado no portal.")

    read_viewstate(form)
    action, payload = build_menu_action(form, menu_action)
    return await session.post(action, data=payload, allow_renewal=allow_renewal)
