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

# ano dos dados -> página de graduação do Anuário daquele ano-base
EDITIONS: dict[int, str] = {
    2020: "https://anuario2021.netlify.app/grad.html",
    2021: "https://anuario2022.netlify.app/grad.html",
    2022: "https://anuario2023.netlify.app/grad.html",
    2023: "https://anuario2024.netlify.app/grad.html",
    2024: "https://anuariounb2025.netlify.app/grad.html",
    2025: "https://anuariounb2026.netlify.app/grad.html",
}
ALLOWED_SUFFIX = ".netlify.app"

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
    if parsed.scheme != "https" or not (parsed.hostname or "").endswith(ALLOWED_SUFFIX):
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
    if key.startswith(("abandono", "deslig", "outros")):
        return "desligados"
    if key.startswith("tranc"):
        return "trancados"
    if key.startswith("transf"):
        return "transferidos"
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


def sync(output_dir: Path, *, years: list[int] | None = None) -> int:
    editions: dict[str, Any] = {}
    with httpx.Client(
        timeout=60.0,
        follow_redirects=True,
        headers={"User-Agent": "Followw-sync/1.0 (dados publicos do DPO/UnB)"},
    ) as client:
        for year in sorted(years or EDITIONS):
            url = EDITIONS[year]
            try:
                page = fetch(client, url)
                courses = parse_edition(page)
            except (httpx.HTTPError, ValueError) as error:
                print(f"[dpo] {year}: falhou ({error}).", file=sys.stderr)
                continue
            if len(courses) < 100:
                # Layout mudou ou a página veio incompleta: não vale gravar números pela metade.
                print(
                    f"[dpo] {year}: só {len(courses)} cursos lidos, descartado.",
                    file=sys.stderr,
                )
                continue
            editions[str(year)] = {
                "fonte": url,
                "preliminar": "preliminar" in (title_of(page) or "").lower(),
                "cursos": list(courses.values()),
            }
            print(f"[dpo] {year}: {len(courses)} cursos.")
    if not editions:
        print("[dpo] nada baixado.", file=sys.stderr)
        return 1
    payload: dict[str, Any] = {"schema_version": SCHEMA_VERSION, "edicoes": editions}
    digest = canonical_hash(payload)
    target = output_dir / "anuario.json"
    if target.exists():
        try:
            if (
                json.loads(target.read_text(encoding="utf-8")).get("content_hash")
                == digest
            ):
                print("[dpo] sem mudança.")
                return 0
        except OSError, ValueError:
            pass
    payload["content_hash"] = digest
    payload["updated_at"] = datetime.now(UTC).isoformat(timespec="seconds")
    output_dir.mkdir(parents=True, exist_ok=True)
    handle, temp = tempfile.mkstemp(dir=output_dir, suffix=".tmp")
    with os.fdopen(handle, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False, separators=(",", ":"))
    os.replace(temp, target)
    print(f"[dpo] gravado em {target}.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--year", type=int, action="append", help="só este ano-base")
    args = parser.parse_args(argv)
    return sync(args.output_dir, years=args.year)


if __name__ == "__main__":
    raise SystemExit(main())
