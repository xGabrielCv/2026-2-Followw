"""Sincroniza boletins oficiais direto do Cebraspe (PAS >= 2018, Vestibular Tradicional UnB e Acesso Enem).

Mantém tudo em `.local/data/cebraspe/` (fora do Git), descarta gravações sem mudança real no
SHA-256 canônico e preserva até 2 backups rotativos anteriores. Extrai exclusivamente tabelas
determinísticas e auditáveis de escores/argumentos mínimos e máximos por curso e cota; editais sem
tabela confiável por curso/cota são registrados apenas no catálogo com motivo explícito, sem inventar
nem distorcer notas de corte.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import shutil
import statistics
import tempfile
import time
import unicodedata
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
from pypdf import PdfReader
from pypdf.errors import PyPdfError

ROOT = Path(__file__).resolve().parents[1]
_ENV_DIR = os.environ.get("CEBRASPE_DATA_DIR", "").strip()
DEFAULT_OUTPUT_DIR = (
    Path(_ENV_DIR) if _ENV_DIR else ROOT / ".local" / "data" / "cebraspe"
)
SCHEMA_VERSION = 1
# Um documento fora do ar ou corrompido não derruba a rodada: fica o que já estava guardado.
UNREADABLE = (httpx.HTTPError, PyPdfError, ValueError)
# Sobe quando a leitura do PDF muda: o boletim já guardado é lido de novo.
READING_VERSION = 4
MIN_YEAR = 2018
MAX_RESPONSE_BYTES = 25 * 1024 * 1024
ALLOWED_HOSTS = frozenset(
    {
        "cebraspe.org.br",
        "www.cebraspe.org.br",
        "cdn.cebraspe.org.br",
        "apis.cebraspe.org.br",
    }
)
ALLOWED_SUFFIXES = (".cebraspe.org.br", ".unb.br")

PAS_PUBLICATIONS_URL = "https://www.cebraspe.org.br/pas-unb/publicacoes/"
VEST_PUBLICATIONS_URL = "https://www.cebraspe.org.br/vestibular-unb-publicacoes/"
CEBRASPE_API_BASE = "https://apis.cebraspe.org.br/cebraspe"

QUOTA_LABELS: dict[str, tuple[str, str]] = {
    "universal": (
        "Sistema Universal",
        "Ampla concorrência (Sistema Universal)",
    ),
    "negros": (
        "Sistema de Cotas para Negros",
        "Cotas para candidatos negros",
    ),
    "trans": (
        "Sistema de Cotas para Trans",
        "Reserva de vagas para pessoas trans",
    ),
    "ep_baixa_ppi": (
        "Escolas Públicas · Renda ≤ SM · PPIQ",
        "Escola pública, baixa renda e autodeclarado preto, pardo, indígena ou quilombola",
    ),
    "ep_baixa_pcd_ppi": (
        "Escolas Públicas · Renda ≤ SM · PcD PPIQ",
        "Escola pública, baixa renda, pessoa com deficiência e PPIQ",
    ),
    "ep_baixa_nao_ppi": (
        "Escolas Públicas · Renda ≤ SM · Não PPIQ",
        "Escola pública, baixa renda, não autodeclarado PPIQ",
    ),
    "ep_baixa_pcd_nao_ppi": (
        "Escolas Públicas · Renda ≤ SM · PcD Não PPIQ",
        "Escola pública, baixa renda, PcD, não autodeclarado PPIQ",
    ),
    "ep_alta_ppi": (
        "Escolas Públicas · Renda > SM · PPIQ",
        "Escola pública, renda acima do limite e PPIQ",
    ),
    "ep_alta_pcd_ppi": (
        "Escolas Públicas · Renda > SM · PcD PPIQ",
        "Escola pública, renda acima do limite, PcD e PPIQ",
    ),
    "ep_alta_nao_ppi": (
        "Escolas Públicas · Renda > SM · Não PPIQ",
        "Escola pública, renda acima do limite, não autodeclarado PPIQ",
    ),
    "ep_alta_pcd_nao_ppi": (
        "Escolas Públicas · Renda > SM · PcD Não PPIQ",
        "Escola pública, renda acima do limite, PcD, não autodeclarado PPIQ",
    ),
}


def _quota_texts(quota_id: str, header: str) -> dict[str, str]:
    """Os nomes da cota como o boletim a define: o limite de renda e a PPI mudaram entre edições."""
    system, description = QUOTA_LABELS[quota_id]
    limit = re.search(r"Renda\s*≤\s*(\d(?:,\d)?)\s*sal", header)
    if limit:
        value = limit.group(1).removesuffix(",0")
        system = re.sub(r"([≤>]) SM", rf"\1 {value} SM", system)
    if "PPI" in header and "PPIQ" not in header:
        system = system.replace("PPIQ", "PPI")
        description = description.replace("PPIQ", "PPI").replace(
            "pardo, indígena ou quilombola", "pardo ou indígena"
        )
    return {"id": quota_id, "sistema": system, "descricao": description}


_EP_ORDER = (
    "ep_baixa_ppi",
    "ep_baixa_pcd_ppi",
    "ep_baixa_nao_ppi",
    "ep_baixa_pcd_nao_ppi",
    "ep_alta_ppi",
    "ep_alta_pcd_ppi",
    "ep_alta_nao_ppi",
    "ep_alta_pcd_nao_ppi",
)
_PAS_QUOTA_ORDER = (*_EP_ORDER, "negros", "universal")
_PAS_NEGROS_FIRST_ORDER = ("negros", *_EP_ORDER, "universal")
_VEST_QUOTA_ORDER_20 = ("negros", *_EP_ORDER, "universal")
_VEST_QUOTA_ORDER_22_AFTER = ("negros", *_EP_ORDER, "trans", "universal")
_VEST_QUOTA_ORDER_22_BEFORE = ("negros", "trans", *_EP_ORDER, "universal")

_SHIFT_ANY_RE = re.compile(r"\b(?:Diurno|Noturno|Integral)\b", re.IGNORECASE)
_SHIFT_PARTIAL_RE = re.compile(
    r"\b(?:Diur(?:no)?|Notur(?:no)?|Integ(?:ral)?)\b", re.IGNORECASE
)
_DEGREE_RE = re.compile(
    r"\((Bacharelado|Licenciatura|Bacharelados?|Tecn[oó]logo)[^)]*\)", re.IGNORECASE
)
_SHIFTS = frozenset({"diurno", "noturno", "integral"})
_DEGREE_PARTIAL_RE = re.compile(r"\((?:Bach|Licenc|Tecn)", re.IGNORECASE)
_HEADER_SKIP_PREFIXES = (
    "observac",
    "argumentos ",
    "sistema ",
    "curso ",
    "campus turn",
    "campus unb turn",
    "renda ",
    "ppiq",
    "ppi ",
    "pcd ",
    "nao ppi",
    "min.",
    "max.",
    "minimo",
    "maximo",
    "para negros",
    "para trans",
    "* ",
    "**",
)


def validate_url(url: str) -> None:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme != "https"
        or parsed.username is not None
        or parsed.password is not None
    ):
        raise ValueError(f"URL insegura para coleta Cebraspe: {url}")
    if host not in ALLOWED_HOSTS and not any(
        host.endswith(s) for s in ALLOWED_SUFFIXES
    ):
        raise ValueError(f"Host não permitido para coleta Cebraspe: {url}")


def _retry_delay(response: httpx.Response, attempt: int) -> float:
    raw = (response.headers.get("retry-after") or "").strip()
    if raw.isdigit():
        return min(float(int(raw)), 10.0)
    return min(1.5 * (attempt + 1), 10.0)


_MAX_REDIRECTS = 5


def fetch_bytes(client: httpx.Client, url: str, *, max_attempts: int = 3) -> bytes:
    validate_url(url)
    for attempt in range(max_attempts):
        current = url
        retry = False
        for _ in range(_MAX_REDIRECTS + 1):
            validate_url(current)
            with client.stream("GET", current, follow_redirects=False) as response:
                if response.is_redirect:
                    location = response.headers.get("location")
                    if not location:
                        raise ValueError(f"Redirecionamento sem destino: {current}")
                    current = urljoin(current, location)
                    continue
                if response.status_code in {429, 503} and attempt < max_attempts - 1:
                    time.sleep(_retry_delay(response, attempt))
                    retry = True
                    break
                response.raise_for_status()
                chunks: list[bytes] = []
                total = 0
                for chunk in response.iter_bytes():
                    total += len(chunk)
                    if total > MAX_RESPONSE_BYTES:
                        raise ValueError(
                            "Arquivo Cebraspe excede o limite de tamanho seguro."
                        )
                    chunks.append(chunk)
                return b"".join(chunks)
        if not retry:
            raise ValueError(f"Muitos redirecionamentos: {url}")
    raise RuntimeError(f"Falha ao baixar {url}")


def fetch_text(client: httpx.Client, url: str) -> str:
    return fetch_bytes(client, url).decode("utf-8", errors="replace")


def _norm(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text or "")
    plain = "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", plain).strip().lower()


def _canonical_campus(text: str) -> str:
    low = _norm(text)
    if "ceilandia" in low or "fce" in low or "fcts" in low:
        return "FCE"
    if "gama" in low or "fcte" in low or "fga" in low:
        return "FCTE"
    if "planaltina" in low or "fup" in low:
        return "FUP"
    return "Darcy Ribeiro"


def _clean_score(token: str) -> str | None:
    compact = re.sub(r"\s+", "", token or "")
    if not compact or compact in {"-", "--", "---", "h"}:
        return None
    # Toda nota sai com três casas: "-129.19" é um número cortado na virada da página
    if m := re.fullmatch(r"-?\d{1,3}\.\d{3}", compact):
        return m.group(0)
    return None


def _detect_layout_columns(lines: list[str], *, mode: str) -> dict[str, Any] | None:
    """Localiza cabeçalho Mín./Máx. em modo layout, centros de colunas e ordem real das cotas."""
    non_empty = [line for line in lines if line.strip()]
    hdr_idx = None
    best_cnt = 0
    _HDR_RE = re.compile(
        r"\bm[ií]n(?:im[oa]?)?\b|\bm[aá]x(?:im[oa]?)?\b", flags=re.IGNORECASE
    )
    for idx, line in enumerate(non_empty[:18]):
        low = _norm(line)
        if "salario" in low:
            continue
        cnt = len(_HDR_RE.findall(line))
        if cnt > best_cnt:
            best_cnt = cnt
            hdr_idx = idx
    if hdr_idx is None or best_cnt < 4:
        return None

    col_hits: list[int] = []
    for r_idx in range(max(0, hdr_idx - 2), min(len(non_empty), hdr_idx + 2)):
        line = non_empty[r_idx]
        low = _norm(line)
        if "salario" in low:
            continue
        matches = list(_HDR_RE.finditer(line))
        if r_idx != hdr_idx and len(matches) < 2:
            continue
        for m in matches:
            center = (m.start() + m.end()) // 2
            if not any(abs(center - prev) <= 3 for prev in col_hits):
                col_hits.append(center)
    col_hits.sort()
    if len(col_hits) not in {20, 22}:
        return None

    hdr_lines = non_empty[max(0, hdr_idx - 5) : min(len(non_empty), hdr_idx + 3)]
    neg_xs = [
        m.start()
        for l in hdr_lines
        for m in [re.search(r"negros", l, flags=re.IGNORECASE)]
        if m is not None
    ]
    ep_xs = [
        m.start()
        for l in hdr_lines
        for m in [
            re.search(r"escolas\s+p[uú]blicas|renda|ppiq|ppi", l, flags=re.IGNORECASE)
        ]
        if m is not None
    ]
    trans_xs = [
        m.start()
        for l in hdr_lines
        for m in [re.search(r"\btrans\b", l, flags=re.IGNORECASE)]
        if m is not None
    ]

    if len(col_hits) == 22:
        if trans_xs and ep_xs and min(trans_xs) > max(ep_xs):
            order = _VEST_QUOTA_ORDER_22_AFTER
        else:
            order = _VEST_QUOTA_ORDER_22_BEFORE
    elif neg_xs and ep_xs and min(neg_xs) < min(ep_xs):
        order = _PAS_NEGROS_FIRST_ORDER if mode == "pas" else _VEST_QUOTA_ORDER_20
    else:
        order = _VEST_QUOTA_ORDER_20 if mode == "vestibular" else _PAS_QUOTA_ORDER

    turno_x: int | None = None
    curso_x: int | None = None
    for l in hdr_lines:
        if m_t := re.search(r"\bTurn[oa]?\b", l, flags=re.IGNORECASE):
            turno_x = m_t.start()
        if m_c := re.search(r"\bCurso\b", l, flags=re.IGNORECASE):
            curso_x = m_c.start()

    score_start = max(0, col_hits[0] - 12)
    if curso_x is not None and turno_x is not None and curso_x < turno_x:
        # Em tabelas Curso | Turno, a primeira coluna de nota fica logo após o fim do Turno (~turno_x + 4),
        # bem à esquerda do centro de "Mín." (evitando cortar números como -18.098 ou -49.851).
        data_starts: list[int] = []
        for l in non_empty[hdr_idx + 1 : hdr_idx + 30]:
            if m_s := _SHIFT_ANY_RE.search(l):
                after_s = l[m_s.end() :]
                if m_tok := re.search(r"-?\d+\.\d+|-\s", after_s):
                    data_starts.append(m_s.end() + m_tok.start())
        if data_starts:
            score_start = max(0, min(score_start, min(data_starts) - 2))
        else:
            score_start = max(0, min(score_start, turno_x + 8))
    # Calcula intervalos horizontais pelos pontos médios para capturar dígitos partidos mesmo sem colar nos vizinhos.
    bounds: list[tuple[int, int]] = []
    for idx, center in enumerate(col_hits):
        left = score_start if idx == 0 else (col_hits[idx - 1] + center) // 2
        right = 9999 if idx + 1 == len(col_hits) else (center + col_hits[idx + 1]) // 2
        bounds.append((left, right))

    return {
        "col_hits": col_hits,
        "bounds": bounds,
        "order": order,
        "score_start": score_start,
        "campus_column": turno_x is not None and (curso_x is None or curso_x > turno_x),
    }


def _extract_row_quotas(
    row_lines: list[str], col_spec: dict[str, Any]
) -> dict[str, dict[str, str | None]] | None:
    col_hits: list[int] = col_spec["col_hits"]
    score_start: int = col_spec["score_start"]
    order: tuple[str, ...] = col_spec["order"]
    expected = len(order) * 2

    # Coleta tokens numéricos por linha no bloco; na maioria das páginas uma linha âncora traz
    # todas as `expected` (20 ou 22) colunas em ordem exata, eliminando deriva horizontal do cabeçalho.
    line_tokens: list[list[tuple[float, str]]] = []
    for line in row_lines:
        row_toks: list[tuple[float, str]] = []
        cut = len(_split_layout_line(line, score_start)[0])
        for match in re.finditer(r"\S+", line):
            if match.start() < cut:
                continue
            text = match.group(0)
            if re.fullmatch(r"-?\d+(?:\.\d+)?|-|h", text):
                row_toks.append(((match.start() + match.end()) / 2, text))
        line_tokens.append(row_toks)

    anchor_idx = next(
        (idx for idx, toks in enumerate(line_tokens) if len(toks) == expected), None
    )
    if anchor_idx is None:
        # Quando 22 colunas vieram com cabeçalho de 20 ou vice-versa, aceita 20 ou 22 exatos.
        anchor_idx = next(
            (idx for idx, toks in enumerate(line_tokens) if len(toks) in {20, 22}), None
        )

    # Notas do mesmo curso em alturas diferentes: se juntas dão a linha inteira, a ordem resolve.
    if anchor_idx is None and sum(map(len, line_tokens)) == expected:
        line_tokens = [sorted(tok for toks in line_tokens for tok in toks)]
        anchor_idx = 0

    # Uma nota quebrada na célula ("-", "212.24", "5") só faz sentido lida de cima para baixo.
    centers: list[float] = (
        [pos for pos, _ in line_tokens[anchor_idx]]
        if anchor_idx is not None and len(line_tokens[anchor_idx]) == expected
        else list(col_hits)
    )
    buckets: list[list[str]] = [[] for _ in range(expected)]
    for toks in line_tokens:
        for pos, tok in toks:
            nearest = min(range(len(centers)), key=lambda c: abs(pos - centers[c]))
            if nearest < expected:
                buckets[nearest].append(tok)

    if sum(1 for b in buckets if b) < len(order):
        # Falha se quase toda a linha veio vazia de tokens de coluna.
        return None

    quotas: dict[str, dict[str, str | None]] = {}
    valid_cells = 0
    for idx, quota_id in enumerate(order):
        min_v = _clean_score("".join(buckets[2 * idx]))
        max_v = _clean_score("".join(buckets[2 * idx + 1]))
        if min_v is not None or max_v is not None:
            valid_cells += 1
            quotas[quota_id] = {"minimo": min_v, "maximo": max_v, "observacao": None}
    return quotas if valid_cells > 0 else None


def _join_course(parts: list[str]) -> str:
    """Junta o nome quebrado em linhas: "(Bacharelado/Lic" + "enciatura)" é uma palavra só."""
    text = re.sub(r"\s+", " ", " ".join(parts).replace("(*)", "*")).strip()
    text = re.sub(
        r"\(\s*((?:Bach|Lic|Tec)[^()]*)\)",
        lambda m: "(" + re.sub(r"\s+", "", m.group(1)) + ")",
        text,
        flags=re.IGNORECASE,
    )
    return re.sub(r"(\w)- (?=\w)", r"\1-", text).strip(" *")


def _joint_entry(name: str, campus: str) -> bool:
    """Engenharias do Gama: uma entrada só, com a escolha durante o curso."""
    low = _norm(name)
    return (
        campus == "FCTE"
        and "engenharia" in low
        and ("/" in name or "engenharias" in low)
    )


def _course_meta(course_part: str, *, shift: str, campus: str) -> dict[str, Any] | None:
    if not course_part or _norm(course_part).startswith(
        ("campus", "turno", "curso", "sistema")
    ):
        return None

    graus: list[str] = []
    if deg_match := _DEGREE_RE.search(course_part):
        inside = deg_match.group(1)
        if "/" in deg_match.group(0):
            graus = ["Bacharelado", "Licenciatura"]
        elif "licenciatura" in _norm(inside):
            graus = ["Licenciatura"]
        elif "tecn" in _norm(inside):
            graus = ["Tecnólogo"]
        else:
            graus = ["Bacharelado"]
        nome = re.sub(_DEGREE_RE, "", course_part).strip(" -–—*")
    elif "licenciatura" in _norm(course_part):
        graus = ["Licenciatura"]
        nome = re.sub(r"\([^)]*$", "", course_part).strip(" -–—*")
    else:
        graus = ["Bacharelado"]
        nome = re.sub(r"\([^)]*$", "", course_part).strip(" -–—*")

    if not nome or len(nome) < 3:
        return None
    graus_sorted = list(dict.fromkeys(graus))
    return {
        "nome": nome.strip(),
        "campus": campus,
        "grau": "/".join(graus_sorted),
        "graus": graus_sorted,
        "turno": shift,
        "ingressoConjunto": _joint_entry(nome, campus),
    }


def _is_header_or_note_line(line: str, score_start: int) -> bool:
    left_norm = _norm(line[:score_start])
    full_norm = _norm(line)
    if full_norm.startswith(_HEADER_SKIP_PREFIXES):
        return True
    if "salario minimo" in full_norm or "salario minino" in full_norm:
        return True
    # Linha com múltiplos Mín./Máx. no cabeçalho
    if len(re.findall(r"m[ií]n\.?|m[aá]x\.?", full_norm)) >= 2:
        return True
    # Subcabeçalho de cotas sem notas nem turno
    if not left_norm and not re.search(r"-?\d+\.\d+|\b-\b", line[score_start:]):
        return True
    if left_norm in {
        "para negros",
        "para trans",
        "ppi",
        "pcd e ppi",
        "nao ppi",
        "pcd e nao ppi",
        "ppiq",
        "pcd e ppiq",
        "nao ppiq",
        "pcd e nao ppiq",
        "min.",
        "max.",
    }:
        return True
    # Evita capturar linha que só contém asterisco/nota de rodapé "(Bacharelado) *" não, rodapé começa com "*"
    return bool(
        full_norm.startswith(
            ("observacoes", "1 )", "(1)", "pcd -", "* cursos", "*cursos")
        )
    )


def _has_score_tokens(right_part: str) -> bool:
    return bool(re.search(r"-?\d+\.\d+|(?:^|\s)-(?:\s|$)", right_part))


def _is_demand_page(lines: list[str]) -> bool:
    return any(_norm(line) == "demanda" for line in lines[:12])


def _starts_notes(line: str) -> bool:
    """Daqui até o fim da página é rodapé; nome de curso nunca começa por asterisco e espaço."""
    return bool(re.match(r"\s*(?:\*{1,3}\s+\w|Observa[cç])", line, re.IGNORECASE))


def _split_layout_line(line: str, score_start: int) -> tuple[str, str]:
    """Divide uma linha layout sem cortar letras de 'Diurno'/'Noturno'/'Integral' no limite esquerdo."""
    cut = min(score_start, len(line))
    # a coluna anda de uma página para outra: a nota nunca vem antes do turno
    if (shift := _SHIFT_ANY_RE.search(line)) and shift.end() > cut:
        cut = shift.end()
    if 0 < cut < len(line) and (line[cut].isalpha() or line[cut - 1].isalpha()):
        while cut < len(line) and line[cut].isalpha():
            cut += 1
    return line[:cut], line[cut:]


def _row_closed_after(block: list[str], score_start: int) -> bool:
    joined_left = " ".join(_split_layout_line(l, score_start)[0].strip() for l in block)
    # "(Bacharelado /" ainda espera "Licenciatura)" na linha de baixo
    if joined_left.count("(") > joined_left.count(")"):
        return False
    return bool(_SHIFT_PARTIAL_RE.search(joined_left)) and bool(
        re.search(
            r"\b(?:Bacharelado|Licenciatura|Tecn[oó]logo)", joined_left, re.IGNORECASE
        )
    )


class _CampusTable:
    """Tabela Campus | Turno | Curso: cada curso começa na linha em que começa o seu campus.

    As células quebram em várias linhas e o nome do curso pode começar acima do campus; a linha
    que passa de uma página para a outra continua a mesma.
    """

    def __init__(self, score_start: int) -> None:
        self.score_start = score_start
        self.rows: list[dict[str, Any]] = []
        self._pending: list[tuple[str, str]] = []
        self._first_word: tuple[str, ...] = ()

    def add_page(self, lines: list[str], page: int) -> None:
        shifts = [
            m.start()
            for line in lines
            if (m := re.search(r"\b(?:Diurn|Noturn|Integra)", line))
        ]
        if not shifts:
            return
        shift_col = min(shifts)
        cells = []
        for line in lines:
            if _starts_notes(line):
                break
            if not line.strip() or _is_header_or_note_line(line, self.score_start):
                continue
            cells.append((line, *self._cells(line, shift_col)))
        if not self._first_word:
            names = [_norm(campus) for _, campus, _, _ in cells]
            self._first_word = (
                ("campus",)
                if any(name.startswith("campus") for name in names)
                else ("ceilandia", "darcy", "gama", "planaltina")
            )
        for line, campus, shift, course in cells:
            self._add(line, campus, shift, course, page)

    def _cells(self, line: str, shift_col: int) -> tuple[str, str, str]:
        campus, shift, course = [], [], []
        for cell in re.finditer(r"\S+(?: \S+)*", line):
            # o nome pode invadir a coluna das notas; nota nunca começa por letra
            text = re.sub(r"(?: -?\d+\.\d+)+$", "", cell.group(0))
            if cell.start() >= self.score_start or not re.search(
                r"[^\W\d]|[/*()—–]", text
            ):
                continue
            if cell.start() < shift_col - 1:
                campus.append(text)
            elif _norm(text) in _SHIFTS or (
                cell.start() <= shift_col + 6
                and _norm(text) in {"diurn", "noturn", "integra", "o", "no", "l"}
            ):
                shift.append(text)
            else:
                course.append(text)
        return " ".join(campus), "".join(shift), " ".join(course)

    def _add(self, line: str, campus: str, shift: str, course: str, page: int) -> None:
        current = self.rows[-1] if self.rows else None
        # a célula do campus pode vir vazia: outro turno já é outro curso
        if _norm(campus).startswith(self._first_word) or (
            current and current["shift"] and len(shift) > 2
        ):
            current = {
                "page": page,
                "lines": [],
                "campus": [],
                "shift": "",
                "course": [],
            }
            self.rows.append(current)
            for pending_line, pending_course in self._pending:
                current["lines"].append(pending_line)
                current["course"].append(pending_course)
            self._pending = []
        elif (
            course and not campus and not shift and (not current or self._full(current))
        ):
            self._pending.append((line, course))
            return
        if current is None:
            return
        current["lines"].append(line)
        current["shift"] += shift
        if campus:
            current["campus"].append(campus)
        if course:
            current["course"].append(course)

    @staticmethod
    def _full(row: dict[str, Any]) -> bool:
        course = _join_course(row["course"])
        return (
            bool(row["shift"])
            and course.count("(") == course.count(")")
            and bool(
                _DEGREE_RE.search(course)
                or _norm(course).startswith("licenciatura em ")
            )
        )

    def courses(self) -> Iterator[tuple[int, list[str], dict[str, Any]]]:
        written: dict[str, set[str]] = {}
        for row in self.rows:
            row["name"] = _join_course(row["course"])
            if row["campus"]:
                row["place"] = _canonical_campus(" ".join(row["campus"]))
                written.setdefault(row["name"], set()).add(row["place"])
        for row in self.rows:
            # sem campus na célula, vale o do mesmo curso em outra linha; na dúvida, fica de fora
            known = (
                {row["place"]} if "place" in row else written.get(row["name"], set())
            )
            if len(known) != 1:
                continue
            meta = _course_meta(
                row["name"],
                shift=row["shift"].capitalize() or "Diurno",
                campus=next(iter(known)),
            )
            if meta:
                yield row["page"], row["lines"], meta


def _stacked_course_meta(
    block: list[str], *, score_start: int, campus: str
) -> dict[str, Any] | None:
    """Tabela Curso | Turno, com o campus no título da seção."""
    joined = " ".join(_split_layout_line(l, score_start)[0].strip() for l in block)
    joined = joined.replace("Noturn o", "Noturno").replace("Diurn o", "Diurno")
    if _norm(joined).startswith(("curso ", "campus turn", "sistema ")):
        return None
    found = _SHIFT_ANY_RE.search(joined)
    return _course_meta(
        _join_course([_SHIFT_ANY_RE.sub("", joined)]),
        shift=found.group(0).capitalize() if found else "Diurno",
        campus=campus,
    )


def extract_boletim_cutoffs(
    pdf_bytes: bytes, *, mode: str, source_url: str
) -> dict[str, Any]:
    """Extrai tabela determinística de argumentos mínimos e máximos por coordenadas de layout."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    text_chars = sum(
        len((reader.pages[idx].extract_text() or "").strip())
        for idx in range(min(4, len(reader.pages)))
    )
    if text_chars < 40 and len(reader.pages) <= 6:
        return {
            "status": "sem_camada_texto",
            "records": [],
            "modalidades": [],
            "stats": [],
            "observacao": "Boletim em imagem escaneada sem camada de texto confiável.",
        }

    records: list[dict[str, Any]] = []
    stats_rows: list[dict[str, Any]] = []
    used_quotas: set[str] = set()
    current_campus = "Darcy Ribeiro"
    header = ""
    found_cutoff_section = False
    active_col_spec: dict[str, Any] | None = None
    campus_table: _CampusTable | None = None
    rows: list[tuple[int, list[str], dict[str, Any], dict[str, Any]]] = []

    for page_num, page in enumerate(reader.pages, start=1):
        txt = page.extract_text() or ""
        low = _norm(txt)

        if "numeros importantes para a composicao do argumento final" in low or (
            "media" in low and "desvio-padrao" in low and "redacao" in low
        ):
            for raw_line in txt.splitlines():
                m_stat = re.match(
                    r"^(Parte\s+[IVX0-9]+(?:\s*[-–—]\s*[^0-9]+)?|Reda[cç][aã]o)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s*$",
                    raw_line.strip(),
                    flags=re.IGNORECASE,
                )
                if m_stat:
                    stats_rows.append(
                        {
                            "prova": re.sub(r"\s+", " ", m_stat.group(1)).strip(),
                            "media": float(m_stat.group(2)),
                            "desvio_padrao": float(m_stat.group(3)),
                        }
                    )

        if (
            "desvio-padrao" in low
            or "vagas nao preenchidas" in low
            or "aprovados por sistema" in low
            or "selecionados por sistema" in low
        ):
            continue

        is_cutoff_page = (
            "argumentos finais minimos e maximos" in low
            or "argumentos minimos e maximos" in low
            or (
                ("sistema universal" in low or "sistema de cotas" in low)
                and ("min." in low or "minimo" in low)
            )
            or (
                found_cutoff_section
                and active_col_spec is not None
                and len(re.findall(r"-?\d+\.\d+", txt)) >= 6
                and bool(_SHIFT_PARTIAL_RE.search(low))
            )
        )
        if not is_cutoff_page:
            continue

        layout_lines = (page.extract_text(extraction_mode="layout") or "").splitlines()
        if found_cutoff_section and _is_demand_page(layout_lines):
            break
        found_cutoff_section = True
        detected = _detect_layout_columns(layout_lines, mode=mode)
        if detected is not None:
            active_col_spec = detected
            header = header or " ".join(layout_lines[:12])
        if active_col_spec is None:
            continue

        score_start = active_col_spec["score_start"]
        if active_col_spec["campus_column"]:
            if campus_table is None:
                campus_table = _CampusTable(score_start)
            campus_table.add_page(layout_lines, page_num)
            continue
        groups: list[tuple[str, list[str]]] = []
        current_block: list[str] = []
        block_campus = current_campus
        pre_buffer: list[str] = []

        def flush_block() -> None:
            nonlocal current_block
            if current_block:
                groups.append((block_campus, current_block))  # noqa: B023
                current_block = []

        for line in layout_lines:
            if not line.strip():
                continue
            if _starts_notes(line):
                break
            full_norm = _norm(line)
            left, right = _split_layout_line(line, score_start)
            left_norm = _norm(left)

            # Título de seção de campus centralizado ou sem notas
            if (
                ("campus unb" in full_norm or full_norm.startswith("campus "))
                and not _has_score_tokens(right)
                and not _SHIFT_PARTIAL_RE.search(full_norm)
                and "curso" not in full_norm
            ):
                flush_block()
                pre_buffer.clear()
                current_campus = _canonical_campus(line)
                continue

            if _is_header_or_note_line(line, score_start):
                continue

            has_shift = bool(_SHIFT_PARTIAL_RE.search(left_norm))
            has_scores = _has_score_tokens(right)

            # Se a linha traz notas + turno, ela é âncora certa de um novo curso,
            # a menos que o nome já tenha começado na linha de cima e ainda falte o turno.
            if (
                has_shift
                and has_scores
                and current_block
                and not _SHIFT_PARTIAL_RE.search(" ".join(current_block))
            ):
                current_block.append(line)
            elif has_shift and has_scores:
                flush_block()
                block_campus = current_campus
                current_block = [*pre_buffer, line]
                pre_buffer.clear()
            elif has_shift and not has_scores:
                # Às vezes o turno está sozinho nesta linha e as notas vieram na anterior? Normalmente na próxima.
                if current_block and not _SHIFT_PARTIAL_RE.search(
                    " ".join(l[:score_start] for l in current_block)
                ):
                    current_block.append(line)
                else:
                    flush_block()
                    block_campus = current_campus
                    current_block = [*pre_buffer, line]
                    pre_buffer.clear()
            elif has_scores:
                # Só nota/continuação de nota ou linha com nota cujo turno veio na linha acima?
                if current_block and not (
                    _row_closed_after(current_block, score_start)
                    and (
                        left_norm not in {"", "*"}
                        or len(re.findall(r"-?\d+\.\d+|-", right)) >= 12
                    )
                ):
                    current_block.append(line)
                else:
                    flush_block()
                    block_campus = current_campus
                    current_block = [*pre_buffer, line]
                    pre_buffer.clear()
            else:
                # Texto sem notas e sem turno: pode fechar o curso anterior OU começar o nome do próximo curso!
                if current_block and _row_closed_after(current_block, score_start):
                    # Só aceita cauda curta de campus/turno (ex.: "Ribeiro", "/ DF", "(Plano Piloto)", "o").
                    # Qualquer nome novo na coluna do Curso abre o próximo bloco.
                    if left_norm in {
                        "o",
                        "ribeiro",
                        "/ df",
                        "df",
                        "(plano piloto)",
                        "*",
                    } or left_norm.startswith(("(plano", "plano piloto", "/ df")):
                        current_block.append(line)
                    else:
                        flush_block()
                        pre_buffer = [line]
                elif current_block:
                    current_block.append(line)
                else:
                    pre_buffer = [*pre_buffer[-2:], line]

        flush_block()

        for row_campus, block in groups:
            meta = _stacked_course_meta(
                block, score_start=score_start, campus=row_campus
            )
            if meta:
                rows.append((page_num, block, meta, active_col_spec))

    if campus_table is not None and active_col_spec is not None:
        rows.extend((*row, active_col_spec) for row in campus_table.courses())
    for page_num, block, meta, col_spec in rows:
        cotas = _extract_row_quotas(block, col_spec)
        if not cotas:
            continue
        used_quotas.update(cotas)
        univ = cotas.get("universal") or {}
        records.append(
            {
                "nome": meta["nome"],
                "campus": meta["campus"],
                "grau": meta["grau"],
                "graus": meta["graus"],
                "turno": meta["turno"],
                "minimo": univ.get("minimo"),
                "maximo": univ.get("maximo"),
                "pagina": page_num,
                "ingressoConjunto": meta["ingressoConjunto"],
                "cotas": cotas,
            }
        )

    if not records:
        return {
            "status": "sem_tabela_corte",
            "records": [],
            "modalidades": [],
            "stats": stats_rows,
            "observacao": (
                "Boletim oficial não publica tabela estruturada de argumentos/notas mínimas e máximas por curso e cota."
            ),
        }

    modalidades = [
        _quota_texts(qid, header)
        for qid in QUOTA_LABELS
        if qid in used_quotas and qid != "universal"
    ]
    return {
        "status": "ok",
        "records": records,
        "modalidades": modalidades,
        "stats": stats_rows,
        "observacao": f"Extraído direto do Boletim Oficial no Cebraspe ({source_url.split('/')[-1]}).",
    }


def _cycle_from_url(url: str) -> str | None:
    if m := re.search(r"(20\d{2})[-_](20\d{2})", url):
        return f"{m.group(1)}–{m.group(2)}"
    if m2 := re.search(r"(20\d{2})_Boletim", url, flags=re.IGNORECASE):
        end = int(m2.group(1))
        return f"{end - 2}–{end}"
    return None


def _year_from_url(url: str) -> int | None:
    if m := re.search(r"/(20\d{2})(?:-\d+)?[_-]?Boletim", url, flags=re.IGNORECASE):
        return int(m.group(1))
    if m2 := re.search(r"(20\d{2})", url):
        return int(m2.group(1))
    return None


def extract_pas_media_dp(
    pdf_bytes: bytes, *, source_url: str, ciclo: str
) -> dict[str, Any] | None:
    """Extrai médias e desvios-padrão oficiais publicados no Edital de Médias e Desvio-Padrão."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    text = "\n".join(
        page.extract_text(extraction_mode="layout") or "" for page in reader.pages
    )
    etapas: dict[str, dict[str, Any]] = {}
    current_stage: str | None = None
    for line in text.splitlines():
        low = _norm(line)
        if re.match(r"^1\s+primeira\s+etapa", low):
            current_stage = "1"
        elif re.match(r"^2\s+segunda\s+etapa", low):
            current_stage = "2"
        elif re.match(r"^3\s+terceira\s+etapa", low):
            current_stage = "3"
        if current_stage is None:
            continue
        nums = re.findall(r"-?\d+\.\d{2,3}", line)
        if len(nums) < 2:
            continue
        stage = etapas.setdefault(current_stage, {})
        mean_v, sd_v = round(float(nums[-2]), 3), round(float(nums[-1]), 3)
        if "inglesa" in low:
            stage["ingles"] = {"media": mean_v, "desvio_padrao": sd_v}
        elif "francesa" in low:
            stage["frances"] = {"media": mean_v, "desvio_padrao": sd_v}
        elif "espanhola" in low:
            stage["espanhol"] = {"media": mean_v, "desvio_padrao": sd_v}
        elif "parte ii" in low or "parte 2" in low:
            stage["parte2"] = {"media": mean_v, "desvio_padrao": sd_v}
        elif "redacao" in low:
            stage["redacao"] = {"media": mean_v, "desvio_padrao": sd_v}
    if len(etapas) < 3 or any(
        "parte2" not in etapas.get(k, {}) or "redacao" not in etapas.get(k, {})
        for k in ("1", "2", "3")
    ):
        return None
    return {
        "ciclo": ciclo,
        "fonte_parametros": "edital-media-dp",
        "url": source_url,
        "linguagem_agrupada": False,
        "etapas": etapas,
    }


def extract_microdata_params(
    pdf_bytes: bytes, *, source_url: str, ciclo: str
) -> dict[str, Any] | None:
    """Computa médias e desvios-padrão direto dos microdados oficiais do Edital de Resultado Final."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    txt = "\n".join(page.extract_text() or "" for page in reader.pages)
    txt = re.sub(r"-\s*\n\s*(\d)", r"-\1", txt)
    txt = re.sub(r"\s+", " ", txt)
    pat = re.compile(
        r"(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*"
        r"(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*"
        r"(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),\s*(-?\d+\.\d{3}),"
    )
    rows = [[float(g) for g in m.groups()] for m in pat.finditer(txt)]
    if len(rows) < 200:
        return None
    cols = [
        (0, "1", "parte1_geral"),
        (1, "1", "parte2"),
        (2, "1", "redacao"),
        (3, "2", "parte1_geral"),
        (4, "2", "parte2"),
        (5, "2", "redacao"),
        (6, "3", "parte1_geral"),
        (7, "3", "parte2"),
        (8, "3", "redacao"),
    ]
    etapas: dict[str, dict[str, Any]] = {"1": {}, "2": {}, "3": {}}
    for idx, st, key in cols:
        vals = [r[idx] for r in rows]
        etapas[st][key] = {
            "media": round(statistics.fmean(vals), 3),
            "desvio_padrao": round(statistics.pstdev(vals), 3),
        }
    return {
        "ciclo": ciclo,
        "fonte_parametros": "microdados-resultado-final",
        "url": source_url,
        "linguagem_agrupada": True,
        "n_candidatos": len(rows),
        "etapas": etapas,
    }


def _match_course_key(nome: str, campus: str, turno: str) -> tuple[str, str, str]:
    c = _norm(re.sub(r"\([^)]*\)", "", nome)).strip(" -–—*")
    c = re.sub(r"\s+", " ", c)
    return (c, _canonical_campus(campus), _norm(turno))


def _campuses_with_vacancies(lines: list[str]) -> Iterator[tuple[str, str]]:
    """Curso e campus da tabela "Cursos com vagas não preenchidas", sem turno."""
    campus: list[str] = []
    course: list[str] = []
    course_col = 0
    for line in [*lines, "Campus"]:
        cells = [
            (m.start(), m.group(0))
            for m in re.finditer(r"\S+(?: \S+)*", line)
            if not re.fullmatch(r"[\d ]+", m.group(0))
        ]
        if cells and _norm(cells[0][1]).startswith("campus"):
            if campus and course:
                yield _course_key(" ".join(course)), _canonical_campus(" ".join(campus))
            campus, course = [], []
            course_col = cells[1][0] if len(cells) > 1 else 0
        for start, text in cells:
            (course if course_col and start >= course_col - 2 else campus).append(text)


def campuses_by_course(pdf_bytes: bytes) -> dict[tuple[str, str], set[str]]:
    """Em que campus cada curso aparece nas outras tabelas do próprio boletim.

    A de demanda separa por turno; a de vagas não preenchidas não (turno vazio na chave).
    """
    found: dict[tuple[str, str], set[str]] = {}
    campus = shift = ""
    name: list[str] = []

    def close() -> None:
        # a tabela separa sílabas: "Adminis-" + "tração (Bacha-" + "relado)"
        text = re.sub(r"(\w)- (?=[a-zà-ú])", r"\1", " ".join(name))
        if name and campus and shift:
            found.setdefault((_course_key(text), shift), set()).add(campus)
        name.clear()

    inside = False
    for page in PdfReader(io.BytesIO(pdf_bytes)).pages:
        lines = (page.extract_text(extraction_mode="layout") or "").splitlines()
        if "vagas nao" in _norm(" ".join(lines[:8])):
            for course, place in _campuses_with_vacancies(lines):
                found.setdefault((course, ""), set()).add(place)
        inside = inside or _is_demand_page(lines)
        if not inside:
            continue
        for line in lines:
            low = _norm(line)
            if not low:
                continue
            if low.startswith("campus unb"):
                close()
                campus, shift = "?", ""
            elif campus == "?" and not shift and low not in _SHIFTS:
                campus = _canonical_campus(line)
            elif low in _SHIFTS:
                close()
                shift = low
            elif low.startswith(("total", "curso", "obs", "*")):
                close()
            elif (left := re.split(r"\s{2,}", line.strip())[0]) and re.search(
                r"\d\s*$", line
            ):
                close()
                name.append(left)
            elif name:
                name.append(left)
    close()
    return found


def settle_campuses(
    records: list[dict[str, Any]], campuses: dict[tuple[str, str], set[str]]
) -> list[dict[str, Any]]:
    """No boletim de 2018–2020 as linhas saíram embaralhadas sob os títulos de campus.

    Vale o campus que a tabela de demanda do mesmo documento dá ao curso, quando é um só. O que ela
    não traz sai da tabela de vagas não preenchidas, que sozinha não prova nada: só lista parte dos cursos.
    """
    if not any(shift for _, shift in campuses):
        return records
    for record in records:
        course = _course_key(record["nome"])
        known = campuses.get((course, _norm(record["turno"]))) or campuses.get(
            (course, "")
        )
        if known and len(known) == 1 and record["campus"] not in known:
            record["campus"] = next(iter(known))
            record["ingressoConjunto"] = _joint_entry(record["nome"], record["campus"])
    return records


def _course_key(name: str) -> str:
    plain = _norm(re.sub(r"\(.*", "", name))
    return re.sub(r"[^a-z]+", " ", plain).strip()


def extract_boletim_vacancies(
    pdf_bytes: bytes, *, mode: str
) -> dict[tuple[str, str, str], dict[str, int]]:
    """Extrai vagas ofertadas, selecionados e vagas não preenchidas do Boletim (quando publicado)."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    out: dict[tuple[str, str, str], dict[str, int]] = {}
    cur_campus = "Darcy Ribeiro"
    for page in reader.pages:
        raw = page.extract_text(extraction_mode="layout") or ""
        low = _norm(raw)
        if "vagas ofertadas" not in low and "vagas nao preenchidas" not in low:
            continue
        lines = raw.splitlines()
        cur_name: list[str] = []
        for line in lines:
            if not line.strip():
                continue
            lnorm = _norm(line)
            if (
                lnorm.startswith(
                    ("cursos com vagas", "campus ", "vagas ", "ofertadas", "observac")
                )
                and "—" not in lnorm
            ):
                if "campus " in lnorm and not re.search(r"\b\d+\b", line):
                    cur_campus = _canonical_campus(line)
                continue
            # Linhas do PAS: Campus | Curso | Turno | Vagas | Selecionados | NaoPreenchidas
            m = re.match(
                r"^(?P<left>.+?)\s+(?P<turno>Diurno|Noturno|Integral)\s+(?P<v>\d+)\s+(?P<sel>\d+)\s+(?P<nao>\d+)\s*$",
                line.strip(),
                flags=re.IGNORECASE,
            )
            if m:
                left = " ".join([*cur_name, m.group("left")]).strip()
                cur_name = []
                camp = (
                    _canonical_campus(left)
                    if (
                        "campus" in _norm(left)
                        or "ribeiro" in _norm(left)
                        or "ceil" in _norm(left)
                        or "gama" in _norm(left)
                        or "planal" in _norm(left)
                    )
                    else cur_campus
                )
                # Remove prefixo de campus quando grudado ao curso
                curso = re.sub(
                    r"^.*?Campus\s+UnB\s+[—–-]\s+(?:Ceil[aâ]ndia|Darcy(?:\s+Ribeiro)?(?:\s*\(Plano Piloto\))?|Gama|Planaltina)(?:\s*/\s*DF)?\s*",
                    "",
                    left,
                    flags=re.IGNORECASE,
                ).strip()
                curso = re.sub(
                    r"^(?:Ribeiro\s*)?\(Plano Piloto\)\s*",
                    "",
                    curso,
                    flags=re.IGNORECASE,
                ).strip()
                if curso:
                    k = _match_course_key(curso, camp, m.group("turno"))
                    out[k] = {
                        "vagas_ofertadas": int(m.group("v")),
                        "selecionados": int(m.group("sel")),
                        "vagas_nao_preenchidas": int(m.group("nao")),
                    }
            else:
                if "ribeiro (plano piloto)" in lnorm and len(lnorm) < 35:
                    cur_campus = "Darcy Ribeiro"
                elif not any(
                    w in lnorm
                    for w in (
                        "vagas",
                        "selecionados",
                        "preenchidas",
                        "total",
                        "aprovados",
                    )
                ):
                    cur_name = [*cur_name[-1:], line.strip()]
    return out


def extract_demanda_pdf(pdf_bytes: bytes) -> dict[tuple[str, str, str], dict[str, Any]]:
    """Extrai Vagas, Inscritos e Demanda (Total e Sistema Universal) por curso/campus/turno."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    out: dict[tuple[str, str, str], dict[str, Any]] = {}
    cur_campus = "Darcy Ribeiro"
    cur_turno = "Diurno"
    for page in reader.pages:
        lines = (page.extract_text(extraction_mode="layout") or "").splitlines()
        name_buf: list[str] = []
        for line in lines:
            s = line.strip()
            if not s:
                continue
            low = _norm(s)
            if "campus unb" in low and not re.search(r"\d+\.\d{2}", s):
                cur_campus = _canonical_campus(s)
                name_buf = []
                continue
            if low in {"diurno", "noturno", "integral"}:
                cur_turno = s.capitalize()
                name_buf = []
                continue
            if low.startswith(
                (
                    "total",
                    "curso",
                    "sistema",
                    "vagas",
                    "campus/curso",
                    "universidade",
                    "centro ",
                    "selec",
                    "programa ",
                    "subprograma",
                    "quadro ",
                    "*",
                    "**",
                    "candidatos",
                )
            ):
                name_buf = []
                continue
            nums = re.findall(r"\b\d+(?:\.\d{2})?\b", s)
            if len(nums) >= 6 and re.search(r"\d+\.\d{2}\s*$", s):
                # As 6 últimas células são: Univ (Vagas, Inscritos, Demanda) e Total (Vagas, Inscritos, Demanda)
                first_num_m = re.search(r"\s+\d+\s+\d+\s+\d+\.\d{2}\b", s)
                left = s[: first_num_m.start()].strip() if first_num_m else ""
                course_txt = " ".join([*name_buf, left]).strip()
                name_buf = []
                if not course_txt or _norm(course_txt).startswith("total"):
                    continue
                uv, ui, _ud, tv, ti, _td = nums[-6:]
                k = _match_course_key(course_txt, cur_campus, cur_turno)
                entry = out.setdefault(
                    k,
                    {
                        "vagas_total": 0,
                        "inscritos_total": 0,
                        "vagas_universal": 0,
                        "inscritos_universal": 0,
                    },
                )
                entry["vagas_total"] += int(float(tv))
                entry["inscritos_total"] += int(float(ti))
                entry["vagas_universal"] += int(float(uv))
                entry["inscritos_universal"] += int(float(ui))
            elif not re.search(r"\d", s):
                name_buf = [*name_buf[-2:], s]
    for entry in out.values():
        vt = entry["vagas_total"]
        vu = entry["vagas_universal"]
        entry["demanda_total"] = (
            round(entry["inscritos_total"] / vt, 2) if vt > 0 else None
        )
        entry["demanda_universal"] = (
            round(entry["inscritos_universal"] / vu, 2) if vu > 0 else None
        )
    return out


def discover_sources(
    client: httpx.Client, extra_sources: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    """Descobre boletins oficiais do PAS (>= 2018), Vestibular Tradicional e Acesso Enem."""
    pas_urls: dict[str, str] = {}
    vest_urls: dict[int, str] = {}
    enem_urls: dict[int, str] = {}
    subprograms: list[dict[str, Any]] = []

    try:
        pas_html = fetch_text(client, PAS_PUBLICATIONS_URL)
        for url in re.findall(
            r'https?://[^\s"\'<>]+\.pdf', pas_html, flags=re.IGNORECASE
        ):
            low = url.lower()
            if "boletim" not in low or "pas" not in low:
                continue
            cycle = _cycle_from_url(url)
            if not cycle:
                continue
            start_year = int(cycle[:4])
            if start_year >= MIN_YEAR:
                pas_urls[cycle] = url
    except httpx.HTTPError, ValueError:
        pass

    try:
        vest_html = fetch_text(client, VEST_PUBLICATIONS_URL)
        for url in re.findall(
            r'https?://[^\s"\'<>]+\.pdf', vest_html, flags=re.IGNORECASE
        ):
            low = url.lower()
            if "boletim" not in low:
                continue
            year = _year_from_url(url)
            if year is None or year < MIN_YEAR:
                continue
            if "acesso-enem" in low or "acesso_enem" in low:
                # Prefere a edição mais completa quando houver mais de um arquivo no ano.
                if year not in enem_urls or "af3" not in low:
                    enem_urls[year] = url
            elif "vestunb" in low and "60-mais" not in low and "60mais" not in low:
                vest_urls[year] = url
    except httpx.HTTPError, ValueError:
        pass

    try:
        sub_data = json.loads(
            fetch_text(client, f"{CEBRASPE_API_BASE}/pas/subprogramas")
        )
        if isinstance(sub_data, list):
            for item in sub_data:
                if not isinstance(item, dict):
                    continue
                anos = [
                    int(a) for a in (item.get("anosPeriodo") or []) if str(a).isdigit()
                ]
                if not anos or min(anos) < MIN_YEAR:
                    continue
                etapa3 = next(
                    (
                        e
                        for e in (item.get("etapas") or [])
                        if str(e.get("etapa")) == "3"
                    ),
                    None,
                )
                cycle_str = f"{min(anos)}–{max(anos)}"
                param_doc_url: str | None = None
                param_doc_kind: str | None = None
                demanda_urls: list[str] = []
                if isinstance(etapa3, dict) and etapa3.get("periodo"):
                    try:
                        det = json.loads(
                            fetch_text(
                                client,
                                f"{CEBRASPE_API_BASE}/pas/subprogramas/{etapa3['periodo']}/3",
                            )
                        )
                        ident = (etapa3.get("eventoDaEtapa") or {}).get("apelido") or ""
                        for f in det.get("arquivosEdital") or []:
                            desc_raw = str(f.get("descricaoArquivo") or "")
                            desc_low = re.sub(r"\s+", " ", desc_raw).strip().lower()
                            fname = str(f.get("nomeArquivo") or "").lstrip("/")
                            if not fname.lower().endswith(".pdf"):
                                continue
                            doc_url = (
                                f"https://cdn.cebraspe.org.br/{fname}"
                                if (f.get("isGuid") or "/" in fname)
                                else f"https://cdn.cebraspe.org.br/pas/{ident}/arquivos/{fname}"
                            ).replace(" ", "%20")
                            if (
                                "média" in desc_low or "media" in desc_low
                            ) and "desvio" in desc_low:
                                param_doc_url = doc_url
                                param_doc_kind = "media_dp"
                            elif (
                                param_doc_kind is None
                                and (
                                    "não eliminadas" in desc_low
                                    or "nao eliminadas" in desc_low
                                    or "não eliminados" in desc_low
                                )
                                and "retificação" not in desc_low
                                and "retificacao" not in desc_low
                                and "inclusão" not in desc_low
                            ) or (
                                param_doc_kind is None
                                and cycle_str.startswith("2021")
                                and "resultado final na prova de redação" in desc_low
                            ):
                                param_doc_url = doc_url
                                param_doc_kind = "microdados"
                            elif (
                                "demanda" in desc_low
                                and "candidato por vaga" in desc_low
                            ):
                                demanda_urls.append(doc_url)
                    except httpx.HTTPError, ValueError:
                        pass
                subprograms.append(
                    {
                        "ciclo": cycle_str,
                        "periodo": item.get("subProgramaDescricao")
                        or item.get("periodo"),
                        "etapa_3_data": etapa3.get("dataProva")
                        if isinstance(etapa3, dict)
                        else None,
                        "param_doc_url": param_doc_url,
                        "param_doc_kind": param_doc_kind,
                        "demanda_urls": demanda_urls,
                    }
                )
    except httpx.HTTPError, ValueError, TypeError:
        pass

    for extra in extra_sources or []:
        if not isinstance(extra, dict) or not extra.get("url"):
            continue
        url = str(extra["url"]).strip()
        try:
            validate_url(url)
        except ValueError:
            continue
        kind = str(extra.get("kind") or "").lower()
        label = str(extra.get("label") or "")
        if kind == "pas":
            cycle = label or _cycle_from_url(url)
            if cycle:
                pas_urls[cycle] = url
        elif kind == "vestibular":
            yr = int(label) if label.isdigit() else _year_from_url(url)
            if yr and yr >= MIN_YEAR:
                vest_urls[yr] = url
        elif kind == "enem":
            yr = int(label) if label.isdigit() else _year_from_url(url)
            if yr and yr >= MIN_YEAR:
                enem_urls[yr] = url

    return {
        "pas": sorted(pas_urls.items(), key=lambda kv: kv[0], reverse=True),
        "vestibular": sorted(vest_urls.items(), key=lambda kv: kv[0], reverse=True),
        "enem": sorted(enem_urls.items(), key=lambda kv: kv[0], reverse=True),
        "subprogramas_pas": subprograms,
    }


def load_existing(target: Path) -> dict[str, Any]:
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except OSError, ValueError:
        return {}


def canonical_hash(payload: dict[str, Any]) -> str:
    body = {k: v for k, v in payload.items() if k not in {"updated_at", "content_hash"}}
    return hashlib.sha256(
        json.dumps(body, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()


def rotate_backups(target: Path, backups_dir: Path, keep: int = 2) -> None:
    if not target.exists():
        return
    backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    dest = backups_dir / f"catalog-{stamp}.json"
    shutil.copy2(target, dest)
    existing = sorted(backups_dir.glob("catalog-*.json"))
    for old in existing[:-keep]:
        old.unlink(missing_ok=True)


def sync(
    output_dir: Path,
    *,
    extra_sources_file: Path | None = None,
    force: bool = False,
    today: datetime | None = None,
) -> int:
    target = output_dir / "catalog.json"
    backups_dir = output_dir / "backups"
    previous = load_existing(target)
    now = today or datetime.now(UTC)

    extra_list: list[dict[str, Any]] = []
    sources_path = extra_sources_file or (output_dir / "sources.json")
    try:
        raw_sources = json.loads(sources_path.read_text(encoding="utf-8"))
        if isinstance(raw_sources, list):
            extra_list = raw_sources
    except OSError, ValueError:
        pass

    prev_pas = {
        str(c.get("ciclo")): c
        for c in (previous.get("pas_cycles") or [])
        if isinstance(c, dict) and c.get("ciclo")
    }
    prev_vest = {
        str(c.get("edicao")): c
        for c in (previous.get("vestibular_editions") or [])
        if isinstance(c, dict) and c.get("edicao")
    }
    prev_enem = {
        str(c.get("edicao")): c
        for c in (previous.get("enem_editions") or [])
        if isinstance(c, dict) and c.get("edicao")
    }

    with httpx.Client(
        timeout=60.0,
        follow_redirects=False,
        headers={"User-Agent": "Followw-cebraspe-sync/1.0 (boletins publicos UnB)"},
    ) as client:
        discovered = discover_sources(client, extra_list)

        prev_params = {
            str(p.get("ciclo")): p
            for p in (previous.get("pas_parameters") or [])
            if isinstance(p, dict) and p.get("ciclo")
        }
        pas_cycles: list[dict[str, Any]] = []
        sub_meta_by_cycle = {
            str(s.get("ciclo")): s
            for s in (discovered.get("subprogramas_pas") or [])
            if isinstance(s, dict) and s.get("ciclo")
        }
        for cycle, url in discovered["pas"]:
            cached = prev_pas.get(cycle)
            if (
                not force
                and cached
                and cached.get("url") == url
                and cached.get("leitura") == READING_VERSION
                and cached.get("registros")
            ):
                pas_cycles.append(cached)
                continue
            try:
                raw_pdf = fetch_bytes(client, url)
                parsed = extract_boletim_cutoffs(raw_pdf, mode="pas", source_url=url)
                if parsed["status"] == "ok" and parsed["records"]:
                    settle_campuses(parsed["records"], campuses_by_course(raw_pdf))
                    vac_map = extract_boletim_vacancies(raw_pdf, mode="pas")
                    dem_map: dict[tuple[str, str, str], dict[str, Any]] = {}
                    sub_info = sub_meta_by_cycle.get(cycle) or {}
                    for dem_url in sub_info.get("demanda_urls") or []:
                        try:
                            dem_pdf = fetch_bytes(client, dem_url)
                            part_dem = extract_demanda_pdf(dem_pdf)
                            for dk, dv in part_dem.items():
                                cur_d = dem_map.setdefault(
                                    dk,
                                    {
                                        "vagas_total": 0,
                                        "inscritos_total": 0,
                                        "vagas_universal": 0,
                                        "inscritos_universal": 0,
                                    },
                                )
                                for fld in (
                                    "vagas_total",
                                    "inscritos_total",
                                    "vagas_universal",
                                    "inscritos_universal",
                                ):
                                    cur_d[fld] += int(dv.get(fld) or 0)
                        except UNREADABLE:
                            pass
                    for dv in dem_map.values():
                        dv["demanda_total"] = (
                            round(dv["inscritos_total"] / dv["vagas_total"], 2)
                            if dv["vagas_total"] > 0
                            else None
                        )
                        dv["demanda_universal"] = (
                            round(dv["inscritos_universal"] / dv["vagas_universal"], 2)
                            if dv["vagas_universal"] > 0
                            else None
                        )

                    for rec in parsed["records"]:
                        mk = _match_course_key(rec["nome"], rec["campus"], rec["turno"])
                        if mk in vac_map:
                            rec.update(vac_map[mk])
                        if mk in dem_map:
                            rec["vagas_ofertadas"] = (
                                rec.get("vagas_ofertadas") or dem_map[mk]["vagas_total"]
                            )
                            rec["inscritos_total"] = dem_map[mk]["inscritos_total"]
                            rec["demanda_total"] = dem_map[mk]["demanda_total"]
                            rec["vagas_universal"] = dem_map[mk]["vagas_universal"]
                            rec["inscritos_universal"] = dem_map[mk][
                                "inscritos_universal"
                            ]
                            rec["demanda_universal"] = dem_map[mk]["demanda_universal"]
                    unfilled_only = [
                        {
                            "nome": uk[0],
                            "campus": uk[1],
                            "turno": uk[2],
                            **uv,
                        }
                        for uk, uv in vac_map.items()
                        if uv.get("selecionados") == 0
                    ]
                    pas_cycles.append(
                        {
                            "ciclo": cycle,
                            "sistema": "Sistema Universal",
                            "url": url,
                            "fonte_origem": "cebraspe-oficial",
                            "leitura": READING_VERSION,
                            "status": "ok",
                            "observacao": parsed["observacao"],
                            "modalidades": parsed["modalidades"],
                            "vagas_zeradas": unfilled_only,
                            "registros": parsed["records"],
                        }
                    )
                    print(
                        f"[cebraspe] PAS {cycle}: {len(parsed['records'])} cursos (dem={len(dem_map)}, vac={len(vac_map)})."
                    )
                elif cached:
                    pas_cycles.append(cached)
            except UNREADABLE as exc:
                print(f"[cebraspe] PAS {cycle} erro: {type(exc).__name__}")
                if cached:
                    pas_cycles.append(cached)

        pas_parameters: list[dict[str, Any]] = []
        for cycle, sub_info in sorted(sub_meta_by_cycle.items(), reverse=True):
            param_url = sub_info.get("param_doc_url")
            param_kind = sub_info.get("param_doc_kind")
            cached_p = prev_params.get(cycle)
            if not param_url or not param_kind:
                if cached_p:
                    pas_parameters.append(cached_p)
                continue
            if (
                not force
                and cached_p
                and cached_p.get("url") == param_url
                and cached_p.get("etapas")
            ):
                pas_parameters.append(cached_p)
                continue
            try:
                raw_p = fetch_bytes(client, param_url)
                extracted = (
                    extract_pas_media_dp(raw_p, source_url=param_url, ciclo=cycle)
                    if param_kind == "media_dp"
                    else extract_microdata_params(
                        raw_p, source_url=param_url, ciclo=cycle
                    )
                )
                if extracted:
                    pas_parameters.append(extracted)
                    print(
                        f"[cebraspe] PAS params {cycle} ({extracted['fonte_parametros']}): {param_kind}"
                    )
                elif cached_p:
                    pas_parameters.append(cached_p)
            except UNREADABLE as exc:
                print(f"[cebraspe] PAS params {cycle} erro: {type(exc).__name__}")
                if cached_p:
                    pas_parameters.append(cached_p)

        # Preserva ciclos já gravados se descoberta parcial falhar temporariamente.
        known_cycles = {c["ciclo"] for c in pas_cycles}
        for cycle, item in sorted(prev_pas.items(), reverse=True):
            if cycle not in known_cycles:
                pas_cycles.append(item)

        vest_editions: list[dict[str, Any]] = []
        for year, url in discovered["vestibular"]:
            key = str(year)
            cached = prev_vest.get(key)
            if (
                not force
                and cached
                and cached.get("url") == url
                and cached.get("leitura") == READING_VERSION
                and cached.get("status") == "ok"
                and cached.get("registros")
            ):
                vest_editions.append(cached)
                continue
            try:
                raw_pdf = fetch_bytes(client, url)
                parsed = extract_boletim_cutoffs(
                    raw_pdf, mode="vestibular", source_url=url
                )
                if cached and cached.get("registros") and not parsed["records"]:
                    vest_editions.append(cached)
                    continue
                vac_map = (
                    extract_boletim_vacancies(raw_pdf, mode="vestibular")
                    if parsed["records"]
                    else {}
                )
                for rec in parsed["records"]:
                    mk = _match_course_key(rec["nome"], rec["campus"], rec["turno"])
                    if mk in vac_map:
                        rec.update(vac_map[mk])
                vest_editions.append(
                    {
                        "edicao": key,
                        "ano": year,
                        "processo": "vestibular",
                        "sistema": "Sistema Universal",
                        "url": url,
                        "fonte_origem": "cebraspe-oficial",
                        "leitura": READING_VERSION,
                        "status": parsed["status"],
                        "observacao": parsed["observacao"],
                        "modalidades": parsed["modalidades"],
                        "estatisticas_prova": parsed["stats"],
                        "vagas_zeradas": [
                            {"nome": uk[0], "campus": uk[1], "turno": uk[2], **uv}
                            for uk, uv in vac_map.items()
                            if uv.get("selecionados") == 0
                        ],
                        "registros": parsed["records"],
                    }
                )
                print(
                    f"[cebraspe] VestUnB {year} ({parsed['status']}): {len(parsed['records'])} cursos."
                )
            except UNREADABLE as exc:
                print(f"[cebraspe] VestUnB {year} erro: {type(exc).__name__}")
                if cached:
                    vest_editions.append(cached)

        enem_editions: list[dict[str, Any]] = []
        for year, url in discovered["enem"]:
            key = str(year)
            cached = prev_enem.get(key)
            if (
                not force
                and cached
                and cached.get("url") == url
                and cached.get("status")
            ):
                enem_editions.append(cached)
                continue
            try:
                raw_pdf = fetch_bytes(client, url)
                parsed = extract_boletim_cutoffs(raw_pdf, mode="enem", source_url=url)
                enem_editions.append(
                    {
                        "edicao": key,
                        "ano": year,
                        "processo": "enem",
                        "sistema": "Sistema Universal",
                        "url": url,
                        "fonte_origem": "cebraspe-oficial",
                        "status": parsed["status"],
                        "observacao": parsed["observacao"],
                        "modalidades": parsed["modalidades"],
                        "registros": parsed["records"],
                    }
                )
                print(
                    f"[cebraspe] AcessoEnem {year} ({parsed['status']}): {len(parsed['records'])} cursos."
                )
            except UNREADABLE as exc:
                print(f"[cebraspe] AcessoEnem {year} erro: {type(exc).__name__}")
                if cached:
                    enem_editions.append(cached)

    payload: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "pas_cycles": sorted(
            pas_cycles, key=lambda item: str(item.get("ciclo")), reverse=True
        ),
        "vestibular_editions": sorted(
            vest_editions, key=lambda item: int(item.get("ano") or 0), reverse=True
        ),
        "enem_editions": sorted(
            enem_editions, key=lambda item: int(item.get("ano") or 0), reverse=True
        ),
        "subprogramas_pas": discovered.get("subprogramas_pas") or [],
        "pas_parameters": sorted(
            pas_parameters, key=lambda item: str(item.get("ciclo")), reverse=True
        ),
    }
    digest = canonical_hash(payload)
    total_records = (
        sum(len(c.get("registros") or []) for c in pas_cycles)
        + sum(len(v.get("registros") or []) for v in vest_editions)
        + sum(len(e.get("registros") or []) for e in enem_editions)
    )
    summary = {
        "status": "unchanged",
        "records": total_records,
        "pas_cycles": len(pas_cycles),
        "vestibular_editions": len(vest_editions),
        "enem_editions": len(enem_editions),
        "content_hash": digest,
    }
    if previous.get("content_hash") == digest:
        print("[cebraspe] sem mudança.")
        print(json.dumps(summary, ensure_ascii=False))
        return 0

    summary["status"] = "updated"
    payload["content_hash"] = digest
    payload["updated_at"] = now.isoformat(timespec="seconds")
    rotate_backups(target, backups_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=output_dir, suffix=".tmp")
    with os.fdopen(handle, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False, separators=(",", ":"))
    os.replace(temp, target)
    print(f"[cebraspe] gravado em {target}.")
    print(json.dumps(summary, ensure_ascii=False))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)
    return sync(args.output_dir, force=args.force)


if __name__ == "__main__":
    raise SystemExit(main())
