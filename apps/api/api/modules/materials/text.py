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
    r"^(word/(document|header\d*|footer\d*|footnotes|endnotes)|ppt/(slides/slide\d+|notesSlides/notesSlide\d+))\.xml$"
)
_SHEET = re.compile(r"^xl/worksheets/sheet\d+\.xml$")
_MAX_PART = 16 * 1024 * 1024
_SHARED = re.compile(r"<(?:\w+:)?si\b[^>]*?(?:/>|>(.*?)</(?:\w+:)?si>)", re.DOTALL)
_ROW = re.compile(r"<(?:\w+:)?row\b[^>]*>(.*?)</(?:\w+:)?row>", re.DOTALL)
_CELL = re.compile(r"<(?:\w+:)?c\b([^>]*?)(?:/>|>(.*?)</(?:\w+:)?c>)", re.DOTALL)
_VALUE = re.compile(r"<(?:\w+:)?v\b[^>]*>(.*?)</(?:\w+:)?v>", re.DOTALL)
_INLINE = re.compile(r"<(?:\w+:)?is\b[^>]*>(.*?)</(?:\w+:)?is>", re.DOTALL)
_COLUMN = re.compile(r'\br="([A-Z]{1,3})\d+"')


def extract(data: bytes, mime: str) -> str:
    """Melhor esforço: imagens e PDF escaneado não têm texto, e um erro de leitura não barra."""
    try:
        if mime == "application/pdf":
            return _pdf(data)
        if mime == office.TEXT:
            return data.decode("utf-8", "ignore")[:_MAX_CHARS]
        if mime == office.XLSX:
            return _sheets(data)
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
            raw = office.read_zip_entry_safe(data, info, _MAX_PART)
            # Um número pode vir partido em vários trechos: parágrafos viram linhas, o resto cola.
            markup = re.sub(r"</(w:p|a:p|si)>", "\n", raw.decode("utf-8", "ignore"))
            parts.append(html.unescape(_TAGS.sub("", markup)))
            size += len(parts[-1])
            if size >= _MAX_CHARS:
                break
    return "\n".join(parts)[:_MAX_CHARS]


def _sheets(data: bytes) -> str:
    """Planilha: o texto por linha e também por coluna, onde o rótulo costuma ficar no topo.

    As células são separadas por ` | ` para dois números vizinhos não virarem um só.
    """
    with zipfile.ZipFile(BytesIO(data)) as archive:
        entries = {info.filename: info for info in archive.infolist()}
    shared = [
        _plain(match.group(1) or "")
        for match in _SHARED.finditer(_part(data, entries.get("xl/sharedStrings.xml")))
    ]
    parts = ["\n".join(shared)[:_MAX_CHARS]]
    size = len(parts[0])
    for name in sorted(entries):
        if size >= _MAX_CHARS or not _SHEET.match(name):
            continue
        rows: list[str] = []
        columns: dict[str, list[str]] = {}
        for row in _ROW.finditer(_part(data, entries[name])):
            cells = []
            for cell in _CELL.finditer(row.group(1)):
                if value := _cell(cell.group(1), cell.group(2) or "", shared):
                    cells.append(value)
                    if column := _COLUMN.search(cell.group(1)):
                        columns.setdefault(column.group(1), []).append(value)
            if cells:
                rows.append(" | ".join(cells) + " |")
                size += len(rows[-1])
            if size >= _MAX_CHARS:
                break
        parts += [
            "\n".join(rows),
            *(" | ".join(items) + " |" for items in columns.values()),
        ]
    # Cada valor aparece duas vezes, na linha e na coluna.
    return "\n".join(parts)[: 3 * _MAX_CHARS]


def _part(data: bytes, info: zipfile.ZipInfo | None) -> str:
    """Uma parte grande demais ou ilegível não apaga o que as outras têm."""
    if info is None:
        return ""
    try:
        return office.read_zip_entry_safe(data, info, _MAX_PART).decode(
            "utf-8", "ignore"
        )
    except office.InvalidOffice, office.ZipEntryTooLarge:
        return ""


def _plain(markup: str) -> str:
    return html.unescape(_TAGS.sub("", markup)).strip()


def _cell(attributes: str, content: str, shared: list[str]) -> str:
    if inline := _INLINE.search(content):
        return _plain(inline.group(1))
    if not (value := _VALUE.search(content)):
        return ""
    text = _plain(value.group(1))
    if re.search(r'\bt="s"', attributes):
        return shared[int(text)] if text.isdigit() and int(text) < len(shared) else ""
    return text
