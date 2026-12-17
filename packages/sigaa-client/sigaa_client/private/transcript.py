import re
from collections.abc import Iterator

from ..exceptions import SigaaParseError
from ..models import Grade, Transcript, TranscriptComponent, TranscriptStatus
from ..utils.pdf import extract_text

_REGISTRATION_RE = re.compile(r"Matrícula\s*:\s*(\d+)", re.IGNORECASE)
_COURSEWORK = "Componentes Curriculares Cursados/Cursando"
_END_OF_COURSEWORK_RE = re.compile(
    r"^(?:Legenda\b|Carga Horária\b|Componentes Curriculares Obrigatórios Pendentes\b|"
    r"Equivalências\s*:|Observações\s*:)",
    re.IGNORECASE,
)
_CUMP_ROW_RE = re.compile(
    r"^(?:(?:\d{4}\.\d|[-–—]+)\s+)?(?:[*#@&%+e§]+\s*)*"
    r"(?P<code>[A-Z]{2,}[0-9]+)\s+.*\s+(?:CUMP|DISP|APR)$"
)


def parse_completed_subjects(pdf: bytes, registration: str) -> set[str]:
    text = extract_text(pdf, layout=True)
    found = _REGISTRATION_RE.search(text)
    if found is None:
        raise SigaaParseError(
            "Matrícula ou componentes cursados ausentes no histórico acadêmico."
        )
    if found[1] != registration:
        raise SigaaParseError("Matrícula do histórico acadêmico não confere.")

    completed: set[str] = set()
    in_coursework = False
    found_coursework = False
    previous = ""
    for line in text.splitlines():
        line = " ".join(line.split())
        if not line:
            continue
        if (
            in_coursework
            and re.fullmatch(r"(?:\d+h?\s+)?(?:--\s+)*(?:CUMP|DISP|APR)", line)
            and re.search(r"(?:\d|--)$", previous)
        ):
            line = f"{previous} {line}"
        previous = line
        if line.startswith(_COURSEWORK):
            in_coursework = True
            found_coursework = True
        elif _END_OF_COURSEWORK_RE.match(line):
            in_coursework = False
        elif in_coursework and (row := _CUMP_ROW_RE.match(line)):
            completed.add(row["code"])
    if not found_coursework:
        raise SigaaParseError("Componentes cursados ausentes no histórico acadêmico.")
    return completed


# Leitura completa (upstream #282): currículo oficial e cada componente com situação e menção.
_CURRICULUM_RE = re.compile(r"Currículo\s*:\s*(\S+)\s+-\s+(\d{4}\.\d)", re.IGNORECASE)
_HEADER_RE = re.compile(r"\b(?:Nota|Menção)\s+Situação\b", re.IGNORECASE)
_ENADE_RE = re.compile(r"^(?:(?:\d{4}\.\d|-+)\s+)?ENADE\b")
_STATUSES = frozenset(status.value for status in TranscriptStatus)
_ROW_START_RE = re.compile(
    r"^(?:(?:\d{4}\.\d|-+)\s+)?(?:[*#@&%+e§]+\s*)?[A-Z]{2,}[0-9]{2,}(?:\s|$)"
)
_ROW_RE = re.compile(
    r"^(?:(?P<semester>\d{4}\.\d)\s+|-+\s+)?(?:[*#@&%+e§]+\s*)?(?P<code>[A-Z]{2,}[0-9]+)"
    r"(?:\s+.+)?\s+\d+\s+\S+\s+(?:-+|\d+(?:[.,]\d+)?%?)\s+(?:(?P<grade>\S+)\s+)?(?P<status>[A-Z]{2,})$"
)


def parse_transcript(pdf: bytes, registration: str) -> Transcript:
    text = extract_text(pdf, layout=True)
    found = _REGISTRATION_RE.search(text)
    if found is None or _COURSEWORK not in text:
        raise SigaaParseError(
            "Matrícula ou componentes cursados ausentes no histórico acadêmico."
        )
    if found[1] != registration:
        raise SigaaParseError("Matrícula do histórico acadêmico não confere.")

    curriculum = _CURRICULUM_RE.search(text)
    if not curriculum:
        raise SigaaParseError("Currículo ausente no histórico acadêmico.")
    components: list[TranscriptComponent] = []
    for line in _coursework(text):
        tokens = line.split()
        if not tokens or _ENADE_RE.match(line):
            continue
        if tokens[-1] not in _STATUSES and not _ROW_START_RE.match(line):
            continue
        row = _ROW_RE.fullmatch(line)
        if not row:
            raise SigaaParseError("Componente inválido no histórico acadêmico.")
        value = row["grade"] or ""
        try:
            grade = Grade(value) if value.strip("-") else None
        except ValueError as error:
            raise SigaaParseError("Menção inválida no histórico acadêmico.") from error
        try:
            status = TranscriptStatus(row["status"])
        except ValueError as error:
            raise SigaaParseError(
                f"Situação `{row['status']}` inválida no histórico acadêmico."
            ) from error
        components.append(
            TranscriptComponent(
                code=row["code"],
                status=status,
                grade=grade,
                semester=row["semester"],
            )
        )
    return Transcript(
        curriculum_code=curriculum[1],
        valid_from=curriculum[2],
        components=tuple(components),
    )


def _coursework(text: str) -> Iterator[str]:
    # Cada página pode mudar a largura das colunas. Leia os campos pelo fim da linha.
    in_table = False
    header = False
    for raw in text.splitlines():
        line = raw.strip()
        if line.startswith(_COURSEWORK):
            if in_table and not header:
                break
            in_table = True
            header = False
        elif in_table and _END_OF_COURSEWORK_RE.match(line):
            if header:
                return
            break
        elif in_table and _HEADER_RE.search(line):
            header = True
        elif in_table and header:
            yield line
    raise SigaaParseError("Tabela de componentes incompleta no histórico acadêmico.")
