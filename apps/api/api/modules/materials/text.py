"""Texto de dentro do arquivo, para o filtro de dados pessoais (nada disto é guardado)."""

import html
import re
import zipfile
from io import BytesIO

from pypdf import PdfReader

from api.modules.materials import office

_MAX_CHARS = 400_000
_TAGS = re.compile(r"<[^>]+>")
# Partes com o texto que a pessoa vê em DOCX, PPTX e XLSX.
_OFFICE_PARTS = re.compile(
    r"^(word/(document|header\d*|footer\d*|footnotes|endnotes)|ppt/(slides/slide\d+|notesSlides/notesSlide\d+)|xl/sharedStrings)\.xml$"
)


def extract(data: bytes, mime: str) -> str:
    """Melhor esforço: imagens e PDF escaneado não têm texto, e um erro de leitura não barra."""
    try:
        if mime == "application/pdf":
            return _pdf(data)
        if mime == office.TEXT:
            return data.decode("utf-8", "ignore")[:_MAX_CHARS]
        if mime in office.OFFICE_TYPES:
            return _office(data)
    except Exception:  # noqa: BLE001 — o arquivo já passou pela varredura de segurança
        return ""
    return ""


def _pdf(data: bytes) -> str:
    parts: list[str] = []
    size = 0
    for page in PdfReader(BytesIO(data)).pages:
        parts.append(page.extract_text() or "")
        size += len(parts[-1])
        if size >= _MAX_CHARS:
            break
    return "\n".join(parts)[:_MAX_CHARS]


def _office(data: bytes) -> str:
    parts: list[str] = []
    size = 0
    with zipfile.ZipFile(BytesIO(data)) as archive:
        for info in archive.infolist():
            if not _OFFICE_PARTS.match(info.filename):
                continue
            raw = office.read_zip_entry_safe(data, info, 16 * 1024 * 1024)
            # Um número pode vir partido em vários trechos: parágrafos viram linhas, o resto cola.
            markup = re.sub(r"</(w:p|a:p|si)>", "\n", raw.decode("utf-8", "ignore"))
            parts.append(html.unescape(_TAGS.sub("", markup)))
            size += len(parts[-1])
            if size >= _MAX_CHARS:
                break
    return "\n".join(parts)[:_MAX_CHARS]
