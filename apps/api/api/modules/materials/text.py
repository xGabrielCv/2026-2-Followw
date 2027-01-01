"""Texto de dentro do arquivo, para o filtro de dados pessoais (nada disto é guardado)."""

import re
import time
import zipfile
from collections.abc import Callable
from contextlib import suppress
from io import BytesIO

from pypdf import PdfReader
from pypdf.errors import LimitReachedError
from pypdf.generic import ArrayObject, IndirectObject

from api.modules.materials import office, scanner
from api.modules.materials.xml_reader import InvalidXml, walk

_MAX_CHARS = 400_000
_MAX_PDF_PAGES = 300
_MAX_PDF_TEXT_STREAM_BYTES = 4 * 1024 * 1024
_MAX_PDF_TEXT_REFS = 200
_MAX_PDF_TEXT_SECONDS = 2.0
# Partes com o texto que a pessoa vê em DOCX, PPTX e XLSX.
_OFFICE_PARTS = re.compile(
    r"^(word/(document|header\d*|footer\d*|footnotes|endnotes)|ppt/(slides/slide\d+|notesSlides/notesSlide\d+))\.xml$"
)
_SHEET = re.compile(r"^xl/worksheets/sheet\d+\.xml$")
_MAX_PART = 16 * 1024 * 1024
_COLUMN = re.compile(r"([A-Z]{1,3})\d+")


class _Enough(Exception):
    """O texto já chegou ao limite: não há por que ler o resto."""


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


def _page_contents_key(page) -> tuple[int, ...] | None:
    if "/Contents" not in page:
        return ()
    ref = page.raw_get("/Contents")
    if isinstance(ref, IndirectObject):
        return (ref.idnum,)
    if isinstance(ref, ArrayObject):
        if len(ref) > _MAX_PDF_TEXT_REFS:
            return None
        if all(isinstance(item, IndirectObject) for item in ref):
            return tuple(item.idnum for item in ref)
    return ()


def _pdf(data: bytes) -> str:
    parts: list[str] = []
    size = 0
    deadline = time.monotonic() + _MAX_PDF_TEXT_SECONDS
    seen_pages: set[tuple[int, ...]] = set()
    seen_streams: set[int] = set()
    for page in PdfReader(BytesIO(data)).pages[:_MAX_PDF_PAGES]:
        if time.monotonic() > deadline:
            break
        key = _page_contents_key(page)
        if key is None:
            continue
        if key:
            if key in seen_pages:
                continue
            seen_pages.add(key)
        try:
            page_bytes = 0
            for stream in scanner.iter_unique_content_streams(page, seen_streams):
                page_bytes += len(
                    scanner.read_pdf_stream_safe(stream, _MAX_PDF_TEXT_STREAM_BYTES)
                )
                if page_bytes > _MAX_PDF_TEXT_STREAM_BYTES:
                    raise LimitReachedError("página grande demais")
        except LimitReachedError:
            continue
        if time.monotonic() > deadline:
            break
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
            pieces: list[str] = []
            _read(
                raw,
                end=lambda tag, pieces=pieces: (
                    pieces.append("\n") if tag in {"p", "si"} else None
                ),
                text=pieces.append,
            )
            parts.append("".join(pieces))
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
    shared = _shared_strings(_part(data, entries.get("xl/sharedStrings.xml")))
    parts = ["\n".join(shared)[:_MAX_CHARS]]
    size = len(parts[0])
    for name in sorted(entries):
        if size >= _MAX_CHARS or not _SHEET.match(name):
            continue
        sheet = _Sheet(shared, _MAX_CHARS - size)
        _read(_part(data, entries[name]), sheet.start, sheet.end, sheet.text)
        size += sheet.size
        parts += [
            "\n".join(sheet.rows),
            *(" | ".join(items) + " |" for items in sheet.columns.values()),
        ]
    # Cada valor aparece duas vezes, na linha e na coluna.
    return "\n".join(parts)[: 3 * _MAX_CHARS]


def _shared_strings(content: bytes) -> list[str]:
    shared: list[str] = []
    pieces: list[str] = []

    def end(tag: str) -> None:
        if tag == "si":
            shared.append("".join(pieces).strip()[:_MAX_CHARS])
            pieces.clear()

    _read(content, end=end, text=pieces.append)
    return shared


class _Sheet:
    """As linhas e as colunas de uma planilha, com o texto de cada célula."""

    def __init__(self, shared: list[str], room: int) -> None:
        self.rows: list[str] = []
        self.columns: dict[str, list[str]] = {}
        self.size = 0
        self._shared = shared
        self._room = room
        self._cells: list[str] = []
        self._cell: dict[str, str] = {}
        self._inline: list[str] | None = None
        self._value: list[str] = []
        self._reading: list[str] | None = None

    def start(self, tag: str, attributes: dict[str, str]) -> None:
        if tag == "c":
            self._cell, self._inline, self._value = attributes, None, []
        elif tag == "is":
            self._reading = self._inline = []
        elif tag == "v":
            self._reading = self._value

    def text(self, value: str) -> None:
        if self._reading is not None:
            self._reading.append(value)

    def end(self, tag: str) -> None:
        if tag in {"is", "v"}:
            self._reading = None
        elif tag == "c":
            self._close_cell()
        elif tag == "row":
            self._close_row()

    def _close_row(self) -> None:
        if self._cells:
            self.rows.append(" | ".join(self._cells) + " |")
            self._cells = []

    def _close_cell(self) -> None:
        text = "".join(self._value if self._inline is None else self._inline).strip()
        if self._inline is None and self._cell.get("t") == "s":
            # `int` recusa um número de milhares de algarismos, e isso desligaria a leitura da planilha
            index = int(text) if text.isdecimal() and len(text) < 10 else -1
            text = self._shared[index] if 0 <= index < len(self._shared) else ""
        if not text:
            return
        self._cells.append(text)
        if column := _COLUMN.fullmatch(self._cell.get("r", "")):
            self.columns.setdefault(column[1], []).append(text)
        # Conta a cada célula: muitas delas podem apontar para o mesmo texto enorme.
        self.size += len(text)
        if self.size >= self._room:
            self._close_row()
            raise _Enough


def _read(
    content: bytes,
    start: Callable[[str, dict[str, str]], None] = lambda _tag, _attributes: None,
    end: Callable[[str], None] | None = None,
    text: Callable[[str], None] | None = None,
) -> None:
    """Uma parte ilegível não apaga o que já se leu dela nem o que as outras têm."""
    with suppress(InvalidXml, _Enough):
        walk(content, start, end, text)


def _part(data: bytes, info: zipfile.ZipInfo | None) -> bytes:
    """Uma parte grande demais ou ilegível não apaga o que as outras têm."""
    if info is None:
        return b""
    try:
        return office.read_zip_entry_safe(data, info, _MAX_PART)
    except office.InvalidOffice:
        return b""
