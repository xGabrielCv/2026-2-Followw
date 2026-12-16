"""Lê uma vez os Anuários antigos do DPO (PDF) e grava os números por curso em JSON.

Os PDFs de 2014 a 2019 (anos-base 2013 a 2018) são tabelas de texto; o de 2020 (ano-base 2019) é a
página web impressa, com a última coluna cortada. Só as tabelas de ingressantes/formados e de
alunos ativos/trancados são lidas: a de movimentação (desligamentos) sai embaralhada no PDF e não
é confiável, então esses anos ficam sem evasão em vez de ter número errado.

Cada linha só entra se fechar a conta da própria tabela (total = 1º + 2º semestre, e total geral =
ativos + trancados). O que não fecha é descartado e contado no relatório. Resultado em
`apps/api/api/data/dpo_historico.json`, que acompanha o código: não é preciso ler PDF de novo.

Uso (precisa do `pdftotext`, do poppler, só aqui; o app em si não precisa):
    python scripts/extract_dpo_pdfs.py CAMINHO_DOS_PDFS
com arquivos `ed2019.pdf` etc. (edição = ano-base + 1).
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "apps" / "api" / "api" / "data" / "dpo_historico.json"
NUMBER = re.compile(r"^(?:\d{1,3}(?:\.\d{3})+|\d+|-)$")
LABEL = re.compile(
    r"^(?P<nome>.+?)\s*\((?P<grau>ABI|[BL/]+)\s*-\s*(?P<turno>[^)]+)\)\s*$"
)
OPEN_LABEL = re.compile(r"\((?:ABI|[BL/]+)\s*-\s*[^)]*$")
START_LABEL = re.compile(r"^\((?:ABI|[BL/]+)\s*-")

FORMADOS = re.compile(
    r"Ingresso de alunos e n.mero de formados nos cursos de gradua", re.IGNORECASE
)
ATIVOS = re.compile(
    r"Alunos regulares (?:registrados )?ativos e com trancamento geral", re.IGNORECASE
)


def to_int(token: str) -> int:
    return 0 if token == "-" else int(token.replace(".", ""))


def pdf_lines(path: Path) -> list[str]:
    out = subprocess.run(
        ["pdftotext", "-enc", "UTF-8", "-layout", str(path), "-"],
        capture_output=True,
        check=True,
    ).stdout
    return out.decode("utf-8", errors="replace").split("\n")


def pdf_raw_lines(path: Path) -> list[str]:
    out = subprocess.run(
        ["pdftotext", "-enc", "UTF-8", "-raw", str(path), "-"],
        capture_output=True,
        check=True,
    ).stdout
    return out.decode("utf-8", errors="replace").split("\n")


def split_numbers(line: str) -> tuple[str, list[int]]:
    """Texto à esquerda e a sequência de números no fim da linha."""
    tokens = line.strip().split()
    numbers: list[int] = []
    while tokens and NUMBER.match(tokens[-1]):
        numbers.insert(0, to_int(tokens.pop()))
    return " ".join(tokens), numbers


def table_regions(lines: list[str], title: re.Pattern[str]) -> list[list[str]]:
    """Trechos que começam num título da tabela de graduação (o sumário e a pós-graduação ficam
    de fora) e vão até o título da tabela seguinte."""
    regions = []
    for i, line in enumerate(lines):
        window = " ".join(lines[i : i + 2])
        if not re.match(r"\s*Tabela", line) or not title.search(line):
            continue  # gráficos e menções soltas não contam
        if "....." in window or not re.search(r"gradua", window, re.IGNORECASE):
            continue
        if re.search(r"mestrado|doutorado", window, re.IGNORECASE):
            continue
        number = re.match(r"\s*Tabela\s+([\d.]+)", line)
        region = [line]
        for follow in lines[i + 1 :]:
            match = re.match(r"\s*Tabela\s+([\d.]+)\s*[-–\u2013]", follow)
            if (
                match
                and number
                and match.group(1) != number.group(1)
                and "....." not in follow
            ):
                break
            region.append(follow)
        regions.append(region)
    return regions


def best_rows(lines: list[str], title: re.Pattern[str], width: int) -> list:
    """O trecho que rende mais linhas válidas (as páginas repetem o título; fica o maior)."""
    candidates = [rows_from(region, width) for region in table_regions(lines, title)]
    return max(candidates, key=len, default=[])


def rows_from(region: list[str], width: int) -> list[tuple[str, str, str, list[int]]]:
    """(nome, grau, turno, números) de cada linha de curso com `width` números."""
    rows = []
    pending = ""
    previous = ""
    for raw in region:
        line = raw.strip()
        if not line or "....." in line:
            continue
        text, numbers = split_numbers(line)
        if not text and numbers:
            # só números: pertencem ao rótulo que ficou esperando
            if pending and len(numbers) == width:
                match = LABEL.match(pending)
                if match:
                    rows.append((match["nome"], match["grau"], match["turno"], numbers))
            pending = ""
            previous = ""
            continue
        label_text = text
        if START_LABEL.match(text) and previous:
            label_text = f"{previous} {text}"
        elif pending and OPEN_LABEL.search(pending):
            label_text = f"{pending} {text}"
        match = LABEL.match(label_text)
        if match and OPEN_LABEL.search(label_text) is None:
            if len(numbers) == width:
                rows.append((match["nome"], match["grau"], match["turno"], numbers))
                pending = ""
            else:
                pending = label_text
            previous = ""
            continue
        # linha de texto sem rótulo completo: unidade, cabeçalho ou começo de rótulo quebrado
        pending = label_text if OPEN_LABEL.search(label_text) else ""
        previous = text if not numbers else ""
    return rows


def parse_edition(lines: list[str]) -> tuple[dict[str, dict], dict[str, int]]:
    report = {"formados": 0, "ativos": 0, "descartadas": 0}
    courses: dict[str, dict] = {}

    def entry(nome: str, grau: str, turno: str) -> dict:
        key = f"{nome.strip()}|{grau}|{turno.strip()}"
        return courses.setdefault(
            key, {"nome": nome.strip(), "grau": grau, "turno": turno.strip()}
        )

    for nome, grau, turno, n in best_rows(lines, FORMADOS, 6):
        if n[0] + n[1] != n[2] or n[3] + n[4] != n[5]:
            report["descartadas"] += 1
            continue
        item = entry(nome, grau, turno)
        item["ingressantes"] = [n[0], n[1], n[2]]
        item["formados"] = [n[3], n[4], n[5]]
        report["formados"] += 1
    for nome, grau, turno, n in best_rows(lines, ATIVOS, 12):
        # ativos 1º (F, M), 2º (F, M); trancados idem; total idem
        ok = all(n[i] + n[4 + i] == n[8 + i] for i in range(4))
        if not ok:
            report["descartadas"] += 1
            continue
        item = entry(nome, grau, turno)
        item["ativos"] = [n[0] + n[1], n[2] + n[3]]
        item["trancados"] = [n[4] + n[5], n[6] + n[7]]
        report["ativos"] += 1
    complete = {
        k: v for k, v in courses.items() if "ingressantes" in v or "ativos" in v
    }
    return complete, report


def parse_printed(lines: list[str]) -> tuple[dict[str, dict], dict[str, int]]:
    """Edição 2020: a página web impressa. O rótulo vem em linhas quebradas e a última coluna é
    cortada, então formados do ano = 1º + 2º semestre."""
    report = {"formados": 0, "ativos": 0, "descartadas": 0}
    courses: dict[str, dict] = {}
    start = next(
        (
            i
            for i, line in enumerate(lines)
            if re.search(
                r"Tabela 3\.\d+:\s*Ingresso de alunos e n.mero de formados", line
            )
        ),
        None,
    )
    if start is None:
        return {}, report
    label = ""
    for line in lines[start:]:
        if re.search(r"Tabela 3\.\d+:(?!\s*Ingresso)", line):
            break
        text = line.strip().lstrip("\x0c")
        if not text:
            continue
        if re.fullmatch(r"[\d. -]+", text):
            numbers = [to_int(t) for t in text.split()]
            match = LABEL.match(label.strip())
            if match and len(numbers) in (5, 6):
                if numbers[0] + numbers[1] == numbers[2]:
                    key = f"{match['nome'].strip()}|{match['grau']}|{match['turno'].strip()}"
                    courses[key] = {
                        "nome": match["nome"].strip(),
                        "grau": match["grau"],
                        "turno": match["turno"].strip(),
                        "ingressantes": numbers[:3],
                        "formados": [numbers[3], numbers[4], numbers[3] + numbers[4]],
                    }
                    report["formados"] += 1
                else:
                    report["descartadas"] += 1
            label = ""
        elif text.startswith(
            (
                "Fonte:",
                "UNIDADE",
                "ACAD",
                "/ HAB",
                "INGRESS",
                "FORMAD",
                "TOTA",
                "1",
                "2",
            )
        ):
            label = ""
        else:
            label = f"{label} {text}".strip()
    return courses, report


# A tabela "alunos regulares registrados" mede outra coisa que "ativos" (inclui trancados e
# outros): não se mistura com a série de ativos, então só ingresso e formados vêm da evolução.
EVOLUTION = {
    "ingressantes": re.compile(r"Evolu.{1,2}o do ingresso de alunos", re.IGNORECASE),
    "formados": re.compile(r"Evolu.{1,2}o do n.mero de alunos formados", re.IGNORECASE),
}
YEARS = re.compile(r"^\D*?((?:19|20)\d\d(?:\s+(?:19|20)\d\d){2,})\s*$")


def evolution_from_pdf(lines: list[str], kind: str) -> dict[str, dict[int, int]]:
    """Série por curso de uma tabela de evolução (um número por ano, 5 anos por linha)."""
    best: dict[str, dict[int, int]] = {}
    for region in table_regions(lines, EVOLUTION[kind]):
        header = next((m for line in region if (m := YEARS.match(line.strip()))), None)
        if header is None:
            continue
        years = [int(y) for y in header.group(1).split()]
        found: dict[str, dict[int, int]] = {}
        for nome, grau, turno, numbers in rows_from(region, len(years)):
            found[f"{nome.strip()}|{grau}|{turno.strip()}"] = dict(
                zip(years, numbers, strict=True)
            )
        if len(found) > len(best):
            best = found
    return best


def evolution_from_html(page: str, kind: str) -> dict[str, dict[int, int]]:
    from html import unescape

    out: dict[str, dict[int, int]] = {}
    for part in re.split(r"(?=<h[1-4][^>]*>)", page):
        head = re.match(r"<h[1-4][^>]*>(.*?)</h[1-4]>", part, re.DOTALL)
        if not head or not EVOLUTION[kind].search(
            unescape(re.sub(r"<[^>]+>", "", head.group(1)))
        ):
            continue
        rows = [
            [
                unescape(re.sub(r"<[^>]+>", "", c)).strip()
                for c in re.findall(r"<t[hd].*?</t[hd]>", r, re.DOTALL)
            ]
            for r in re.findall(r"<tr.*?</tr>", part, re.DOTALL)
        ]
        if not rows or len(rows[0]) < 4:
            continue
        years = [int(y) for y in rows[0][1:] if y.isdigit()]
        for cells in rows[1:]:
            match = LABEL.match(cells[0]) if cells else None
            if match and len(cells) == 1 + len(years):
                out[
                    f"{match['nome'].strip()}|{match['grau']}|{match['turno'].strip()}"
                ] = dict(
                    zip(
                        years,
                        [to_int(c) if NUMBER.match(c) else 0 for c in cells[1:]],
                        strict=True,
                    )
                )
        if out:
            break
    return out


MIN_EVOLUTION_ROWS = 80
# De 2020 em diante o sync baixa as tabelas completas direto da página do Anuário.
LAST_YEAR_IN_SEED = 2019
# Um valor só entra sem tabela detalhada se pelo menos duas publicações diferentes dizem o mesmo:
# as tabelas de evolução do DPO às vezes trazem linhas trocadas (Medicina Veterinária com 2.445
# alunos), e só a concordância entre edições separa o certo do errado.
MIN_AGREEING_EDITIONS = 2


def collect_evolution(
    folder: Path,
) -> dict[str, dict[str, dict[int, list[tuple[int, int]]]]]:
    """kind -> curso -> ano -> [(valor, edição), ...], uma observação por edição."""
    result: dict[str, dict[str, dict[int, list[tuple[int, int]]]]] = {
        k: {} for k in EVOLUTION
    }
    sources: list[tuple[int, str, Path]] = []
    for path in folder.glob("ed*.pdf"):
        # de 2020 em diante o PDF é a página web impressa: as tabelas saem embaralhadas
        if 2008 <= int(path.stem[2:]) <= 2019:
            sources.append((int(path.stem[2:]), "pdf", path))
    for path in folder.glob("web*.html"):
        sources.append((int(path.stem[3:]), "html", path))
    for edition, kind_of, path in sorted(sources):
        lines = pdf_lines(path) if kind_of == "pdf" else []
        page = (
            path.read_text(encoding="utf-8", errors="replace")
            if kind_of == "html"
            else ""
        )
        for kind in EVOLUTION:
            data = (
                evolution_from_pdf(lines, kind)
                if kind_of == "pdf"
                else evolution_from_html(page, kind)
            )
            if len(data) < MIN_EVOLUTION_ROWS:
                print(
                    f"  edição {edition} ({kind_of}) {kind}: {len(data)} linhas, ignorada"
                )
                continue
            print(f"  edição {edition} ({kind_of}) {kind}: {len(data)} cursos")
            for key, series in data.items():
                for year, value in series.items():
                    result[kind].setdefault(key, {}).setdefault(year, []).append(
                        (value, edition)
                    )
    return result


def agreed(observations: list[tuple[int, int]]) -> int | None:
    """O valor que pelo menos duas edições repetem (e nenhum concorrente com a mesma força)."""
    counts: dict[int, int] = {}
    for value, _ in observations:
        counts[value] = counts.get(value, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: -item[1])
    if not ranked or ranked[0][1] < MIN_AGREEING_EDITIONS:
        return None
    if len(ranked) > 1 and ranked[1][1] == ranked[0][1]:
        return None
    return ranked[0][0]


def combine(
    detail: dict[int, dict[str, dict]],
    evolution: dict[str, dict[str, dict[int, list[tuple[int, int]]]]],
) -> tuple[dict[int, dict[str, dict]], dict[str, int]]:
    """Junta as tabelas detalhadas e as de evolução, conferindo uma contra a outra."""
    report = {
        "detalhe_confirmado": 0,
        "detalhe_divergente": 0,
        "so_evolucao": 0,
        "descartados": 0,
    }
    samples: list[str] = []
    years = set(detail)
    for series in evolution.values():
        for values in series.values():
            years.update(values)
    merged: dict[int, dict[str, dict]] = {}
    for year in sorted(years):
        rows = {key: dict(row) for key, row in detail.get(year, {}).items()}
        for kind, series in evolution.items():
            for key, values in series.items():
                if year not in values:
                    continue
                observations = values[year]
                consensus = agreed(observations)
                nome, grau, turno = key.split("|")
                row = rows.get(key)
                field = 2
                has_detail = row is not None and kind in row and not row.get("parcial")
                if has_detail:
                    mine = row[kind][field]
                    if any(value == mine for value, _ in observations):
                        report["detalhe_confirmado"] += 1
                        continue
                    report["detalhe_divergente"] += 1
                    # edições mais novas repetindo outro número = o DPO corrigiu a tabela antiga
                    support = sum(1 for value, _ in observations if value == consensus)
                    if consensus is not None and (
                        support >= 3 or (mine == 0 and support >= 2)
                    ):
                        row[kind] = row[kind][:2] + [consensus]
                        report["revisado_por_edicoes_novas"] = (
                            report.get("revisado_por_edicoes_novas", 0) + 1
                        )
                    else:
                        samples.append(
                            f"{year} {kind} {key}: detalhe {mine} x {observations}"
                        )
                    continue
                if consensus is None:
                    report["descartados"] += 1
                    continue
                if row is None:
                    row = rows[key] = {
                        "nome": nome,
                        "grau": grau,
                        "turno": turno,
                        "parcial": True,
                    }
                    report["so_evolucao"] += 1
                row[kind] = [0, 0, consensus]
        merged[year] = rows
    for line in samples[:15]:
        print("   ", line)
    return merged, report


MIN_COVERAGE = 0.85


def drop_thin_fields(merged: dict[int, dict[str, dict]]) -> dict[int, dict[str, dict]]:
    """Um campo só vale num ano se cobre quase tantos cursos quanto nos melhores anos: soma
    parcial de ingressantes (ex.: 7.593 num ano de ~9.600) pior que não ter o número."""
    fields = ("ingressantes", "formados", "ativos")
    count = {
        (year, f): sum(1 for row in rows.values() if f in row and not _empty(row[f]))
        for year, rows in merged.items()
        for f in fields
    }
    best = {f: max((count[(y, f)] for y in merged), default=0) for f in fields}
    for year, rows in merged.items():
        for f in fields:
            if best[f] and count[(year, f)] < MIN_COVERAGE * best[f]:
                if count[(year, f)]:
                    print(
                        f"  {year}: {f} cobre {count[(year, f)]}/{best[f]} cursos, descartado"
                    )
                for row in rows.values():
                    row.pop(f, None)
    return {
        year: {k: r for k, r in rows.items() if any(f in r for f in fields)}
        for year, rows in merged.items()
    }


def _empty(value: list[int]) -> bool:
    return not any(value)


def main(folder: Path) -> int:
    detail: dict[int, dict[str, dict]] = {}
    for year in range(2013, 2021):
        path = folder / f"ed{year}.pdf"
        if not path.exists():
            continue
        data_year = year - 1
        if year == 2020:
            courses, report = parse_printed(pdf_raw_lines(path))
        else:
            courses, report = parse_edition(pdf_lines(path))
        print(f"{data_year}: {len(courses)} cursos {report}")
        if len(courses) < 120 or not any("formados" in c for c in courses.values()):
            print(f"  {data_year}: tabela detalhada incompleta, só entra pela evolução")
            continue
        detail[data_year] = courses
    print("tabelas de evolução:")
    evolution = collect_evolution(folder)
    merged, report = combine(detail, evolution)
    print("conferência entre tabelas:", report)
    merged = drop_thin_fields(merged)
    editions = {
        str(year): {
            "fonte": "Anuários Estatísticos do DPO/UnB (PDF e página web, extraídos uma vez)",
            "preliminar": False,
            "origem": "pdf",
            "cursos": list(rows.values()),
        }
        for year, rows in merged.items()
        if len(rows) >= 80 and year <= LAST_YEAR_IN_SEED
    }
    web = ROOT / ".local" / "data" / "dpo" / "anuario.json"
    if web.exists():
        # Edições web já fechadas entram na semente: o app funciona sem rede nem sync.
        for year, edition in json.loads(web.read_text(encoding="utf-8"))[
            "edicoes"
        ].items():
            if not edition.get("preliminar"):
                editions[year] = {**edition, "origem": "web"}
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(
            {"schema_version": 2, "edicoes": editions},
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(f"{len(editions)} anos gravados em {OUTPUT}: {sorted(editions)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1])))
