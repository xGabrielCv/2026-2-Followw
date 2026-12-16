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
from datetime import UTC, datetime
from html import unescape
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

ROOT = Path(__file__).resolve().parents[1]
_ENV = os.environ.get("DPO_DATA_DIR", "").strip()
DEFAULT_OUTPUT_DIR = Path(_ENV) if _ENV else ROOT / ".local" / "data" / "dpo"
MAX_RESPONSE_BYTES = 12 * 1024 * 1024
SCHEMA_VERSION = 2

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

# Tabelas usadas: título -> chave
TABLES = {
    "3.4 ": "ingresso_formados",
    "3.12 ": "ativos_trancados",
    "3.16 ": "movimentacao",
}
LABEL = re.compile(r"^(?P<nome>.+?)\s*\((?P<grau>ABI|[BL/]+)\s*-\s*(?P<turno>[^)]+)\)$")


def number(text: str) -> int:
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


def _validate(url: str) -> None:
    parsed = urlparse(url)
    host = parsed.hostname or ""
    if parsed.scheme != "https" or not (
        host.endswith(ALLOWED_SUFFIX) or host in ALLOWED_HOSTS
    ):
        raise ValueError(f"Host não permitido: {url}")


def fetch(client: httpx.Client, url: str) -> str:
    _validate(url)
    with client.stream("GET", url) as response:
        _validate(str(response.url))
        response.raise_for_status()
        chunks: list[bytes] = []
        total = 0
        for chunk in response.iter_bytes():
            total += len(chunk)
            if total > MAX_RESPONSE_BYTES:
                raise ValueError("Resposta acima do limite seguro.")
            chunks.append(chunk)
    return b"".join(chunks).decode("utf-8", errors="replace")


def split_tables(page: str) -> dict[str, list[list[str]]]:
    """Linhas (células já sem tags) das tabelas 3.4, 3.12 e 3.16, achadas pelo título."""
    found: dict[str, list[list[str]]] = {}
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
    return found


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


def parse_edition(page: str) -> dict[str, dict[str, Any]]:
    """Um registro por curso+grau+turno, juntando as três tabelas.

    O layout muda de ano para ano (colunas de sexo "OUTROS", grupos de movimentação diferentes),
    então os grupos são lidos do cabeçalho em vez de por posição fixa.
    """
    tables = split_tables(page)
    courses: dict[str, dict[str, Any]] = {}

    def entry(label: str) -> dict[str, Any] | None:
        match = LABEL.match(label.strip())
        if not match:
            return None
        key = f"{match['nome'].strip()}|{match['grau']}|{match['turno'].strip()}"
        return courses.setdefault(
            key,
            {
                "nome": match["nome"].strip(),
                "grau": match["grau"],
                "turno": match["turno"].strip(),
            },
        )

    for cells in tables.get("ingresso_formados", []):
        item = entry(cells[0]) if len(cells) >= 7 else None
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
        for cells in active:
            item = (
                entry(cells[0])
                if len(cells) == 1 + sum(sizes) and len(sizes) == 6
                else None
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
        for cells in movement:
            item = entry(cells[0]) if len(cells) == 1 + 2 * len(groups) else None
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
        _validate(CATALOG)
        response = client.get(CATALOG)
        response.raise_for_status()
        items = response.json().get("items", [])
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


def candidate_urls(client: httpx.Client, edition: int) -> list[str]:
    urls = [pattern.format(edition=edition) for pattern in HOST_PATTERNS]
    for base in catalog_bases(client):
        if str(edition) in base and base not in urls:
            urls.append(base)
    return [f"{base}/grad.html" for base in urls]


def load_existing(target: Path) -> dict[str, Any]:
    try:
        data = json.loads(target.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except OSError, ValueError:
        return {}


def sync(
    output_dir: Path, *, years: list[int] | None = None, today: datetime | None = None
) -> int:
    """Baixa o que falta: edições já fechadas não são lidas de novo, as preliminares são
    conferidas a cada vez, e a edição do ano seguinte é procurada sozinha."""
    target = output_dir / "anuario.json"
    previous = load_existing(target)
    editions: dict[str, Any] = dict(previous.get("edicoes") or {})
    now = today or datetime.now(UTC)
    # edição publicada no ano seguinte ao dos dados: procura até a do ano que vem
    wanted = years or list(range(FIRST_WEB_EDITION - 1, now.year + 1))
    with httpx.Client(
        timeout=60.0,
        follow_redirects=True,
        headers={"User-Agent": "Followw-sync/1.0 (dados publicos do DPO/UnB)"},
    ) as client:
        for year in sorted(wanted):
            known = editions.get(str(year))
            if isinstance(known, dict) and not known.get("preliminar") and not years:
                continue  # edição fechada: não muda mais
            page = None
            for url in candidate_urls(client, year + 1):
                try:
                    page = fetch(client, url)
                except httpx.HTTPError, ValueError:
                    continue
                courses = parse_edition(page)
                if len(courses) >= 100:
                    break
                page = None
            if page is None:
                if known is None and year < now.year:
                    print(f"[dpo] {year}: edição ainda não publicada.")
                continue
            editions[str(year)] = {
                "fonte": url,
                "preliminar": "preliminar" in (title_of(page) or "").lower(),
                "cursos": list(courses.values()),
            }
            print(f"[dpo] {year}: {len(courses)} cursos ({url}).")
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
