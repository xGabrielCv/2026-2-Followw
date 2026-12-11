import re
from datetime import date

from bs4 import BeautifulSoup, Tag

from ..config import DASHBOARD_PATH, EVALUATION_LIST_PATH, SIGAA_BASE_URL
from ..exceptions import SessionRenewed, SigaaParseError
from ..utils.jsf import build_postback, link_params, read_form, read_viewstate
from ..utils.parsing import clean_text, parse_datetime
from .session import Session

_MENU_FORM = "menu:form_menu_discente"
_LIST_ACTION = (
    "menu_form_menu_discente_discente_menu:A]"
    "#{ calendarioAvaliacaoInstitucionalBean.listar }"
)
_LIST_TITLE = "Lista de Avaliações Institucionais"
_RESPOND = "form:responder"
_PERIOD_RE = re.compile(r"(\d{2}/\d{2}/\d{4})\s+[aà]\s+(\d{2}/\d{2}/\d{4})")


class InstitutionalEvaluations:
    def __init__(self, session: Session) -> None:
        self._session = session

    async def has_pending(self, today: date) -> bool:
        try:
            return await self._check(today, allow_renewal=True)
        except SessionRenewed:
            return await self._check(today, allow_renewal=False)

    async def _check(self, today: date, *, allow_renewal: bool) -> bool:
        remaining = None
        while remaining is None or remaining:
            # Cada visita à introdução consome o ViewState da lista.
            response = await self._session.get(
                DASHBOARD_PATH, allow_renewal=allow_renewal
            )
            menu = read_form(BeautifulSoup(response.text, "lxml"), _MENU_FORM)
            page = await self._navigate(
                menu,
                DASHBOARD_PATH,
                {"id": "", "jscook_action": _LIST_ACTION},
                allow_renewal,
            )
            heading = page.select_one("#conteudo h2")
            if not heading or not clean_text(heading).endswith(_LIST_TITLE):
                raise SigaaParseError("Lista de avaliações institucionais ausente.")
            form = read_form(page, "form")
            opened = _open_ids(form, today)
            remaining = opened if remaining is None else remaining & opened
            if not remaining:
                return False
            current = remaining.pop()
            intro = await self._navigate(
                form,
                EVALUATION_LIST_PATH,
                {_RESPOND: _RESPOND, "id": current},
                allow_renewal,
            )
            if intro.select_one("#painel-erros li"):
                continue
            title = intro.select_one("#conteudo h2")
            if not title or clean_text(title) != "Avaliação Institucional":
                raise SigaaParseError("Introdução da avaliação institucional ausente.")
            if any(
                clean_text(link) == "Preencher Avaliação" and link.get("onclick")
                for link in intro.select("#conteudo form a[onclick]")
            ):
                return True
        return False

    async def _navigate(
        self, form: Tag, path: str, fields: dict[str, str], allow_renewal: bool
    ) -> BeautifulSoup:
        action, payload = build_postback(form, fields, read_viewstate(form))
        if (
            action != SIGAA_BASE_URL + path
            or form.get("name", form["id"]) != form["id"]
        ):
            raise SigaaParseError(
                "Destino inesperado na navegação da avaliação institucional."
            )
        response = await self._session.post(
            action, data=payload, allow_renewal=allow_renewal
        )
        return BeautifulSoup(response.text, "lxml")


def _open_ids(form: Tag, today: date) -> set[str]:
    caption = form.select_one("table.formulario > caption")
    if not caption or clean_text(caption) != _LIST_TITLE:
        raise SigaaParseError("Tabela de avaliações institucionais ausente.")
    ids = set()
    for row in caption.parent.select("tr"):
        link = row.find("a", id=_RESPOND)
        if not link:
            continue
        cells = row.find_all("td", recursive=False)
        period = _PERIOD_RE.fullmatch(clean_text(cells[4])) if len(cells) >= 5 else None
        params = link_params(link)
        identifier = params.get("id", "")
        if (
            not period
            or not identifier.isascii()
            or not identifier.isdecimal()
            or params.get(_RESPOND) != _RESPOND
        ):
            raise SigaaParseError(
                "Período ou ação inválida na avaliação institucional."
            )
        start, end = (
            parse_datetime(value, "%d/%m/%Y", "da avaliação institucional").date()
            for value in period.groups()
        )
        if start <= today <= end:
            ids.add(identifier)
    return ids
