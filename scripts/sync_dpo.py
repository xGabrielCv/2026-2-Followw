"""Baixa os números públicos de graduação direto do Anuário Estatístico da UnB (DPO).

Fonte primária: as edições do Anuário publicadas pelo Decanato de Planejamento, Orçamento e
Avaliação Institucional (DPO/UnB), que o Tamburetei também usa. Aqui a leitura é direta: cada
edição traz, por curso, os ingressantes, formados, ativos, trancados e movimentação do ano. Tudo
fica em `.local/data/dpo/anuario.json` (fora do Git). Não há dado pessoal: são totais por curso.

Só baixa de hosts públicos conhecidos, com limite de tamanho, e só reescreve o arquivo se o
conteúdo mudou de fato.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import unicodedata
from datetime import UTC, datetime
from html import unescape
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx

ROOT = Path(__file__).resolve().parents[1]
_ENV = os.environ.get("DPO_DATA_DIR", "").strip()
DEFAULT_OUTPUT_DIR = Path(_ENV) if _ENV else ROOT / ".local" / "data" / "dpo"
MAX_RESPONSE_BYTES = 12 * 1024 * 1024
SCHEMA_VERSION = 4

# Primeira edição publicada como página web (ano-base 2020, edição 2021). As anteriores são PDF e
# já estão no arquivo `apps/api/api/data/dpo_historico.json`, lido uma vez por `extract_dpo_pdfs.py`.
FIRST_WEB_EDITION = 2021
# Cada edição tem o ano seguinte ao dos dados e muda de endereço: já foi `anuarioAAAA`, depois
# `anuariounbAAAA`. Os dois são testados, para achar a edição nova sem precisar mexer aqui.
HOST_PATTERNS = (
    "https://anuario{edition}.netlify.app",
    "https://anuariounb{edition}.netlify.app",
)
CATALOG = "https://repositoriodpo.unb.br/wp-json/tainacan/v2/collection/82/items?perpage=100&fetch_only=title,document"
ALLOWED_SUFFIX = ".netlify.app"
ALLOWED_HOSTS = frozenset({"repositoriodpo.unb.br"})

# Tabelas usadas: prefixo -> chave
TABLES = {
    "3.2 ": "ingresso_vias",
    "3.4 ": "ingresso_formados",
    "3.12 ": "ativos_trancados",
    "3.15 ": "disciplinas",
    "3.16 ": "movimentacao",
    "3.21 ": "inclusao",
    "3.26 ": "pcd",
    "3.27 ": "extra_327",
}
LABEL = re.compile(
    r"^(?P<nome>.+?)\s*\((?P<grau>ABI|[BL/]+)\s*[-–—]\s*(?P<turno>[^)]+)\)$"
)

_UNIT_HEADER = re.compile(r"^(.+?)\s*[-–—]\s*([A-Za-zÀ-ÿ0-9]{2,10})$")
_CAMPUS_UNITS = {
    "FCTE": "FCTE",
    "FGA": "FCTE",
    "FCTS": "FCE",
    "FCE": "FCE",
    "FUP": "FUP",
}


def _unit_info(text: str) -> tuple[str | None, str | None]:
    """Extrai sigla da unidade acadêmica (ex.: FCTS, FCTE, FT) e campus UnB a partir de cabeçalho de seção."""
    clean = re.sub(r"\s+", " ", (text or "").strip())
    if not clean or LABEL.match(clean):
        return None, None
    norm = _norm_header(clean)
    if norm.startswith(("unidade", "total geral", "fonte", "observa")):
        return None, None
    match = _UNIT_HEADER.match(clean)
    if match:
        acronym = match.group(2).strip().upper()
        campus = _CAMPUS_UNITS.get(acronym, "Darcy Ribeiro")
        return acronym, campus
    if "ceilandia" in norm or "saude fcts" in norm:
        return "FCTS", "FCE"
    if "gama" in norm or "engenharia fcte" in norm:
        return "FCTE", "FCTE"
    if "planaltina" in norm:
        return "FUP", "FUP"
    return None, None


def number(text: str) -> int:
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


def percent_value(text: str) -> float | None:
    cleaned = re.sub(r"[^\d,.-]", "", (text or "").replace(",", "."))
    if not cleaned:
        return None
    try:
        return round(float(cleaned), 2)
    except ValueError:
        return None


def _norm_header(text: str) -> str:
    ascii_text = (
        unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    )
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.lower()).strip()


def _validate(url: str) -> None:
    parsed = urlparse(url)
    host = parsed.hostname or ""
    if parsed.scheme != "https" or not (
        host.endswith(ALLOWED_SUFFIX) or host in ALLOWED_HOSTS
    ):
        raise ValueError(f"Host não permitido: {url}")


_MAX_REDIRECTS = 5


def fetch(client: httpx.Client, url: str) -> str:
    current = url
    for _ in range(_MAX_REDIRECTS + 1):
        _validate(current)
        with client.stream("GET", current, follow_redirects=False) as response:
            if response.is_redirect:
                location = response.headers.get("location")
                if not location:
                    raise ValueError(f"Redirecionamento sem destino: {current}")
                current = urljoin(current, location)
                continue
            response.raise_for_status()
            chunks: list[bytes] = []
            total = 0
            for chunk in response.iter_bytes():
                total += len(chunk)
                if total > MAX_RESPONSE_BYTES:
                    raise ValueError("Resposta acima do limite seguro.")
                chunks.append(chunk)
            return b"".join(chunks).decode("utf-8", errors="replace")
    raise ValueError(f"Muitos redirecionamentos: {url}")


def split_tables(page: str) -> dict[str, list[list[str]]]:
    """Linhas (células já sem tags) das tabelas do capítulo de Graduação."""
    found, _ = _split_tables_with_titles(page)
    return found


def _split_tables_with_titles(
    page: str,
) -> tuple[dict[str, list[list[str]]], dict[str, str]]:
    found: dict[str, list[list[str]]] = {}
    titles: dict[str, str] = {}
    for part in re.split(r"(?=<h[1-4][^>]*>)", page):
        head = re.match(r"<h[1-4][^>]*>(.*?)</h[1-4]>", part, re.DOTALL)
        if not head:
            continue
        title = unescape(re.sub(r"<[^>]+>", "", head.group(1))).strip()
        key = next(
            (name for prefix, name in TABLES.items() if title.startswith(prefix)), None
        )
        if key is None or key in found:
            continue
        rows = []
        for row in re.findall(r"<tr.*?</tr>", part, re.DOTALL):
            cells = re.findall(r"<t[hd].*?</t[hd]>", row, re.DOTALL)
            rows.append(
                [unescape(re.sub(r"<[^>]+>", "", cell)).strip() for cell in cells]
            )
        found[key] = rows
        titles[key] = title
    return found, titles


def _blocks(sexes: list[str]) -> list[int]:
    """Tamanho de cada bloco (um semestre de um grupo): cada FEM abre um bloco novo."""
    sizes: list[int] = []
    for cell in sexes:
        if cell.upper().startswith("FEM") or not sizes:
            sizes.append(0)
        sizes[-1] += 1
    return sizes


def _movement_group(name: str) -> str:
    key = re.sub(r"[^a-z]", "", name.lower().replace("ã", "a").replace("á", "a"))
    if key.startswith(("registrado", "ativos")):
        return "base"
    # "Outros" das edições antigas inclui transferência e mudança de curso (nota da tabela 3.16);
    # a edição de 2025 separou isso em "Transferidos". Para a série ficar comparável, os dois contam.
    if key.startswith(("abandono", "deslig", "outros", "transf")):
        return "desligados"
    if key.startswith("tranc"):
        return "trancados"
    return "total"


def _canonical_key(name: str, degree: str, shift: str) -> str:
    clean_name = re.sub(r"\s*-\s*", " - ", _norm_header(name)).strip()
    return f"{clean_name}|{degree.upper()}|{_norm_header(shift)}"


def _parse_admission_ways(rows: list[list[str]], entry) -> None:
    """Tabela 3.2: ingresso por Vestibular, PAS, ENEM e outras vias (1º + 2º sem)."""
    header = next(
        (
            row
            for row in rows
            if len(row) > 4 and "VESTIBULAR" in _norm_header(row[1]).upper()
        ),
        None,
    )
    if header is None:
        return
    # Cada coluna após a primeira é par (1º/2º sem), exceto `Total Geral` (1 coluna).
    groups: list[tuple[str, int]] = []
    for title in header[1:]:
        norm = _norm_header(title)
        if norm.startswith("total"):
            groups.append(("total", 1))
        else:
            groups.append((norm, 2))
    expected = 1 + sum(width for _, width in groups)
    for cells in rows:
        item = entry(cells[0]) if len(cells) == expected else None
        if not item:
            continue
        pos = 1
        vestibular = pas = enem = outras = 0
        for norm, width in groups:
            subtotal = sum(number(v) for v in cells[pos : pos + width])
            pos += width
            if norm.startswith("vestibular"):
                vestibular += subtotal
            elif norm.startswith("pas"):
                pas += subtotal
            elif norm.startswith("enem"):
                enem += subtotal
            elif norm != "total":
                outras += subtotal
        item["ingresso_vias"] = {
            "vestibular": vestibular,
            "pas": pas,
            "enem": enem,
            "outras": outras,
            "total": vestibular + pas + enem + outras,
        }


def _discipline_group(name: str) -> str:
    norm = _norm_header(name)
    if norm.startswith("matricul"):
        return "matriculas"
    if norm.startswith("aprovad"):
        return "aprovados"
    if norm.startswith("reprovad"):
        return "reprovados"
    if norm.startswith("trancad"):
        return "trancados"
    if "aprovacao" in norm:
        return "pct_aprovacao"
    if "reprovacao" in norm:
        return "pct_reprovacao"
    if "trancamento" in norm:
        return "pct_trancamento"
    return "outros"


def _parse_disciplines(rows: list[list[str]], entry) -> None:
    """Tabela 3.15: matrículas e rendimento oficial em disciplinas por curso."""
    header = next(
        (row for row in rows if len(row) >= 4 and row[0].upper().startswith("UNIDADE")),
        None,
    )
    if header is None:
        return
    groups = [_discipline_group(name) for name in header[1:]]
    expected = 1 + 2 * len(groups)
    for cells in rows:
        item = entry(cells[0]) if len(cells) == expected else None
        if not item:
            continue
        counts: dict[str, int] = {}
        pcts: dict[str, list[float]] = {}
        for idx, group in enumerate(groups):
            first_raw, second_raw = cells[1 + 2 * idx], cells[2 + 2 * idx]
            if group in {"matriculas", "aprovados", "reprovados", "trancados"}:
                counts[group] = number(first_raw) + number(second_raw)
            elif group.startswith("pct_"):
                vals = [
                    v
                    for v in (percent_value(first_raw), percent_value(second_raw))
                    if v is not None
                ]
                if vals:
                    pcts[group] = vals
        if not counts.get("matriculas"):
            continue
        record: dict[str, Any] = {
            "matriculas": counts["matriculas"],
            "aprovados": counts.get("aprovados", 0),
        }
        if "reprovados" in counts:
            record["reprovados"] = counts["reprovados"]
        if "trancados" in counts:
            record["trancados"] = counts["trancados"]
        # Se a edição publica % oficial por semestre, pondera só quando sem contagens diretas;
        # caso contrário calcula ou usa a média dos dois semestres publicada.
        if "reprovados" in counts and "trancados" in counts:
            total = counts["matriculas"]
            record["taxa_aprovacao"] = round(counts["aprovados"] / total * 100, 2)
            record["taxa_reprovacao"] = round(counts["reprovados"] / total * 100, 2)
            record["taxa_trancamento"] = round(counts["trancados"] / total * 100, 2)
        elif "pct_aprovacao" in pcts:
            vals = pcts["pct_aprovacao"]
            record["taxa_aprovacao"] = round(sum(vals) / len(vals), 2)
            if "pct_reprovacao" in pcts:
                rvals = pcts["pct_reprovacao"]
                record["taxa_reprovacao"] = round(sum(rvals) / len(rvals), 2)
        item["disciplinas"] = record


def _parse_inclusion(rows: list[list[str]], entry) -> None:
    """Tabela 3.21: políticas de inclusão e reservas de vaga registradas por curso."""
    header = next(
        (row for row in rows if len(row) >= 4 and row[0].upper().startswith("UNIDADE")),
        None,
    )
    if header is None:
        return
    norms = [_norm_header(h) for h in header]
    for cells in rows:
        item = entry(cells[0]) if len(cells) == len(norms) else None
        if not item:
            continue
        ppi = renda = pcd = escola_publica = total = 0
        has_total = False
        for idx, norm in enumerate(norms[1:], start=1):
            val = number(cells[idx])
            if norm.startswith("total"):
                total = val
                has_total = True
                continue
            if (
                "ppi" in norm
                or "etnica" in norm
                or "quilomb" in norm
                or "indigena" in norm
            ):
                ppi += val
            elif "renda" in norm or "social" in norm:
                renda += val
            elif "pcd" in norm or "deficiencia" in norm:
                pcd += val
            elif "escola publica" in norm:
                escola_publica += val
        cotas = {
            "ppi": ppi,
            "renda": renda,
            "pcd": pcd,
            "escola_publica": escola_publica,
            "total": total if has_total else (ppi + renda + pcd + escola_publica),
        }
        item["inclusao"] = cotas


def _parse_pcd(rows: list[list[str]], entry) -> None:
    """Tabela 3.26: estudantes PcD registrados no curso."""
    header = next(
        (row for row in rows if len(row) >= 3 and row[0].upper().startswith("UNIDADE")),
        None,
    )
    if header is None:
        return
    norms = [_norm_header(h) for h in header]
    total_idx = next(
        (idx for idx, norm in enumerate(norms) if norm.startswith("total")), None
    )
    for cells in rows:
        item = entry(cells[0]) if len(cells) == len(norms) else None
        if not item:
            continue
        item["pcd"] = (
            number(cells[total_idx])
            if total_idx is not None
            else sum(number(v) for v in cells[1:])
        )


def _parse_research_grants(rows: list[list[str]], entry) -> None:
    """Tabela 3.27 (quando traz bolsas de pesquisa): total de bolsas concedidas."""
    header = next(
        (row for row in rows if len(row) == 5 and row[0].upper().startswith("UNIDADE")),
        None,
    )
    if header is None:
        return
    for cells in rows:
        item = entry(cells[0]) if len(cells) == 5 else None
        if item:
            item["bolsas_pesquisa"] = sum(number(v) for v in cells[1:])


def parse_edition(page: str) -> dict[str, dict[str, Any]]:
    """Um registro por curso+grau+turno, juntando fluxo, ingresso, rendimento, inclusão e PcD."""
    tables, titles = _split_tables_with_titles(page)
    courses: dict[str, dict[str, Any]] = {}
    aliases: dict[str, str] = {}
    section_unit: dict[str, str | None] = {"unidade": None, "campus": None}

    def track_header(label: str) -> None:
        unit, campus = _unit_info(label)
        if unit:
            section_unit["unidade"] = unit
            section_unit["campus"] = campus

    def reset_unit() -> None:
        section_unit["unidade"] = None
        section_unit["campus"] = None

    def entry(label: str) -> dict[str, Any] | None:
        clean = label.strip()
        match = LABEL.match(clean)
        if not match:
            track_header(clean)
            return None
        nome = match["nome"].strip()
        grau = match["grau"]
        turno = match["turno"].strip()
        canonical = _canonical_key(nome, grau, turno)
        key = aliases.setdefault(canonical, f"{nome}|{grau}|{turno}")
        record = courses.setdefault(key, {"nome": nome, "grau": grau, "turno": turno})
        if section_unit["unidade"] and "unidade" not in record:
            record["unidade"] = section_unit["unidade"]
        if section_unit["campus"] and "campus" not in record:
            record["campus"] = section_unit["campus"]
        return record

    reset_unit()
    for cells in tables.get("ingresso_formados", []):
        if not cells:
            continue
        item = entry(cells[0]) if len(cells) >= 7 else (track_header(cells[0]) and None)
        if item:
            item["ingressantes"] = [
                number(cells[1]),
                number(cells[2]),
                number(cells[3]),
            ]
            item["formados"] = [number(cells[4]), number(cells[5]), number(cells[6])]

    active = tables.get("ativos_trancados", [])
    sexes = next(
        (row for row in active if row and row[0] in {"-", ""} and "FEM" in row[1:]),
        None,
    )
    if sexes is not None:
        sizes = _blocks(sexes[1:])
        reset_unit()
        for cells in active:
            if not cells:
                continue
            item = (
                entry(cells[0])
                if len(cells) == 1 + sum(sizes) and len(sizes) == 6
                else (track_header(cells[0]) and None)
            )
            if not item:
                continue
            values, start, blocks = cells[1:], 0, []
            for size in sizes:
                blocks.append(sum(number(v) for v in values[start : start + size]))
                start += size
            item["ativos"] = blocks[0:2]
            item["trancados"] = blocks[2:4]

    movement = tables.get("movimentacao", [])
    header = next(
        (
            row
            for row in movement
            if len(row) > 3 and row[0].upper().startswith("UNIDADE")
        ),
        None,
    )
    if header is not None:
        groups = [_movement_group(name) for name in header[1:]]
        reset_unit()
        for cells in movement:
            if not cells:
                continue
            item = (
                entry(cells[0])
                if len(cells) == 1 + 2 * len(groups)
                else (track_header(cells[0]) and None)
            )
            if not item:
                continue
            sums = {"desligados": [0, 0]}
            for index, group in enumerate(groups):
                pair = [number(cells[1 + 2 * index]), number(cells[2 + 2 * index])]
                if group == "base":
                    item["registrados"] = pair
                elif group == "desligados":
                    sums["desligados"] = [
                        a + b for a, b in zip(sums["desligados"], pair, strict=True)
                    ]
            item["desligados"] = sums["desligados"]

    _parse_admission_ways(tables.get("ingresso_vias", []), entry)
    _parse_disciplines(tables.get("disciplinas", []), entry)
    _parse_inclusion(tables.get("inclusao", []), entry)
    _parse_pcd(tables.get("pcd", []), entry)
    if "bolsa" in _norm_header(titles.get("extra_327", "")):
        _parse_research_grants(tables.get("extra_327", []), entry)
    return courses


def title_of(page: str) -> str | None:
    match = re.search(r"<title>(.*?)</title>", page, re.DOTALL)
    return unescape(match.group(1)).strip() if match else None


def canonical_hash(payload: dict[str, Any]) -> str:
    body = {k: v for k, v in payload.items() if k not in {"updated_at", "content_hash"}}
    return hashlib.sha256(
        json.dumps(body, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()


def catalog_bases(client: httpx.Client) -> list[str]:
    """Endereços de edições web que o repositório do DPO lista (se o catálogo responder)."""
    try:
        items = json.loads(fetch(client, CATALOG)).get("items", [])
    except httpx.HTTPError, ValueError, AttributeError:
        return []
    bases = []
    for item in items:
        document = item.get("document") if isinstance(item, dict) else None
        if (
            isinstance(document, str)
            and document.startswith("https://")
            and document.endswith("netlify.app/")
        ):
            bases.append(document.rstrip("/"))
    return bases


def candidate_urls(
    client: httpx.Client, edition: int, *, bases: list[str] | None = None
) -> list[str]:
    urls = [pattern.format(edition=edition) for pattern in HOST_PATTERNS]
    discovered = catalog_bases(client) if bases is None else bases
    for base in discovered:
        if str(edition) in base and base not in urls:
            urls.append(base)
    return [f"{base}/grad.html" for base in urls]


def load_existing(target: Path) -> dict[str, Any]:
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except OSError, ValueError:
        return {}


def _edition_needs_refresh(known: Any) -> bool:
    if not isinstance(known, dict):
        return True
    if known.get("preliminar"):
        return True
    return int(known.get("rich_version") or 0) < SCHEMA_VERSION


def sync(
    output_dir: Path, *, years: list[int] | None = None, today: datetime | None = None
) -> int:
    """Baixa as edições mais recentes (inclusive preliminares/preview) e mantém tabelas completas."""
    target = output_dir / "anuario.json"
    previous = load_existing(target)
    editions: dict[str, Any] = dict(previous.get("edicoes") or {})
    now = today or datetime.now(UTC)
    with httpx.Client(
        timeout=60.0,
        follow_redirects=False,
        headers={"User-Agent": "Followw-sync/1.0 (dados publicos do DPO/UnB)"},
    ) as client:
        bases = catalog_bases(client)
        discovered_years = {
            int(match.group(1)) - 1
            for base in bases
            if (match := re.search(r"(20\d{2})", base))
            and int(match.group(1)) >= FIRST_WEB_EDITION
        }
        # Procura até duas edições à frente (ano-base atual + preview da próxima edição).
        wanted = years or sorted(
            {*range(FIRST_WEB_EDITION - 1, now.year + 2), *discovered_years}
        )
        for year in sorted(wanted):
            known = editions.get(str(year))
            if not _edition_needs_refresh(known) and not years:
                continue  # edição fechada já enriquecida: não muda mais
            page = None
            fetched_url = ""
            for url in candidate_urls(client, year + 1, bases=bases):
                try:
                    page = fetch(client, url)
                except httpx.HTTPError, ValueError:
                    continue
                courses = parse_edition(page)
                if len(courses) >= 100:
                    fetched_url = url
                    break
                page = None
            if page is None:
                if known is None and year < now.year:
                    print(f"[dpo] {year}: edição ainda não publicada.")
                continue
            editions[str(year)] = {
                "fonte": fetched_url,
                "preliminar": "preliminar" in (title_of(page) or "").lower(),
                "rich_version": SCHEMA_VERSION,
                "cursos": list(courses.values()),
            }
            print(f"[dpo] {year}: {len(courses)} cursos ({fetched_url}).")
    if not editions:
        print("[dpo] nada baixado.", file=sys.stderr)
        return 1
    payload: dict[str, Any] = {"schema_version": SCHEMA_VERSION, "edicoes": editions}
    digest = canonical_hash(payload)
    newest = editions[max(editions, key=int)]
    summary = {
        "status": "unchanged",
        "records": len(newest.get("cursos") or []),
        "content_hash": digest,
        "anos": sorted(editions, key=int),
    }
    if previous.get("content_hash") == digest:
        print("[dpo] sem mudança.")
        print(json.dumps(summary, ensure_ascii=False))
        return 0
    summary["status"] = "updated"
    payload["content_hash"] = digest
    payload["updated_at"] = now.isoformat(timespec="seconds")
    output_dir.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=output_dir, suffix=".tmp")
    with os.fdopen(handle, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False, separators=(",", ":"))
    os.replace(temp, target)
    print(f"[dpo] gravado em {target}.")
    print(json.dumps(summary, ensure_ascii=False))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--year", type=int, action="append", help="só este ano-base")
    args = parser.parse_args(argv)
    return sync(args.output_dir, years=args.year)


if __name__ == "__main__":
    raise SystemExit(main())
