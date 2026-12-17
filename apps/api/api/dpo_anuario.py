"""Números por curso lidos direto do Anuário Estatístico da UnB (DPO), com as contas corrigidas.

`scripts/sync_dpo.py` baixa as edições do Anuário para `.local/data/dpo/anuario.json` (fora do
Git). Aqui os números viram séries por curso e o panorama da UnB. O Tamburetei só serve de
catálogo de cursos (nome, campus, slug): os números vêm do Anuário.

Três cuidados que a cópia do Tamburetei não tinha:

* Formados do ano ÷ ingressantes do mesmo ano não é taxa de sucesso: são turmas diferentes. Vira
  "formados por ingressante" e só aparece quando faz sentido (cursos de ingresso conjunto, como as
  engenharias da FCTE, têm os ingressantes numa linha e os formados em outra: 2 ingressantes e 81
  formados dava 4050%).
* A tabela de movimentação muda de colunas a cada edição (abandono, desligamento voluntário,
  outros, desligados). O Tamburetei lia só duas, então 2020 e 2022 vinham com evasão perto de 0%.
  Aqui os grupos são lidos do cabeçalho; se uma edição mesmo assim não publicar, fica sem taxa.
* O panorama da UnB somava cinco anos de matriculados como se fosse um número só.
"""

from __future__ import annotations

import json
import os
import re
import unicodedata
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_PATH = ROOT / ".local" / "data" / "dpo" / "anuario.json"
DPO_PATH = _DEFAULT_PATH
# Semente versionada: edições antigas lidas uma vez dos PDFs do Anuário (`scripts/extract_dpo_pdfs.py`)
# mais as páginas web já fechadas. O arquivo baixado pelo sync tem prioridade ano a ano.
_DEFAULT_SEED = Path(__file__).resolve().parent / "data" / "dpo_historico.json"
SEED_PATH = _DEFAULT_SEED

_CACHE_KEY: tuple[Any, ...] | None = None
_CACHE_DATA: dict[str, Any] | None = None

# Abaixo disso, a edição não publicou a movimentação dos alunos (fração dos registrados).
_MIN_MOVEMENT_SHARE = 0.01
# Ingresso pequeno demais para a razão formados/ingressantes dizer alguma coisa.
_MIN_ENTRANTS_FOR_RATIO = 10


def resolve_path() -> Path:
    if DPO_PATH != _DEFAULT_PATH:
        return DPO_PATH
    override = os.environ.get("DPO_DATA_DIR", "").strip()
    return Path(override) / "anuario.json" if override else DPO_PATH


def resolve_seed() -> Path:
    if SEED_PATH != _DEFAULT_SEED:
        return SEED_PATH
    override = os.environ.get("DPO_SEED_PATH", "").strip()
    return Path(override) if override else SEED_PATH


def _read(path: Path) -> tuple[tuple[int, int] | None, dict[str, Any]]:
    try:
        stat = path.stat()
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError, ValueError:
        return None, {}
    return (stat.st_mtime_ns, stat.st_size), data if isinstance(data, dict) else {}


def _stamp(path: Path) -> tuple[int, int] | None:
    try:
        stat = path.stat()
    except OSError:
        return None
    return stat.st_mtime_ns, stat.st_size


def load() -> dict[str, Any]:
    """Semente + arquivo baixado, ano a ano (o mais novo e o baixado vencem)."""
    global _CACHE_KEY, _CACHE_DATA
    path, seed_path = resolve_path(), resolve_seed()
    key = (path, _stamp(path), seed_path, _stamp(seed_path))
    if _CACHE_KEY == key and _CACHE_DATA is not None:
        return _CACHE_DATA
    _, seed = _read(seed_path)
    _, local = _read(path)
    editions: dict[str, Any] = {}
    for source in (seed, local):
        raw = source.get("edicoes")
        if isinstance(raw, dict):
            editions.update({str(y): e for y, e in raw.items() if isinstance(e, dict)})
    data: dict[str, Any] = {
        "edicoes": editions,
        "updated_at": local.get("updated_at") or seed.get("updated_at"),
    }
    _CACHE_KEY, _CACHE_DATA = key, data
    return data


_FIELDS = (
    ("ingressantes", "ingresso"),
    ("formados", "formados"),
    ("ativos", "ativos"),
    ("trancados", "trancados"),
    ("desligados", "desligamentos"),
    ("ingresso_vias", "vias de ingresso"),
    ("disciplinas", "rendimento em disciplinas"),
    ("inclusao", "cotas/inclusão"),
    ("pcd", "PcD"),
    ("bolsas_pesquisa", "bolsas de pesquisa"),
)


def editions_overview() -> list[dict[str, Any]]:
    """Por ano: de onde veio (PDF lido uma vez, página web), se é preliminar e o que trouxe."""
    seed_path, path = resolve_seed(), resolve_path()
    _, seed = _read(seed_path)
    _, local = _read(path)
    seed_editions = seed.get("edicoes") if isinstance(seed.get("edicoes"), dict) else {}
    local_editions = (
        local.get("edicoes") if isinstance(local.get("edicoes"), dict) else {}
    )
    result = []
    for year in sorted({*seed_editions, *local_editions}, key=int):
        edition = local_editions.get(year) or seed_editions.get(year)
        courses = [row for row in edition.get("cursos") or [] if isinstance(row, dict)]
        published = [
            label
            for field, label in _FIELDS
            if any(_published(row, field) for row in courses)
        ]
        if "desligamentos" in published and not movement_published(courses):
            published.remove("desligamentos")
        result.append(
            {
                "ano": int(year),
                "origem": "pdf" if edition.get("origem") == "pdf" else "web",
                "arquivo": "baixado" if year in local_editions else "semente",
                "preliminar": bool(edition.get("preliminar")),
                "cursos": len(courses),
                "campos": published,
                "fonte": str(edition.get("fonte") or ""),
            }
        )
    return result


def available() -> bool:
    return bool(load().get("edicoes"))


def updated_at() -> str | None:
    value = load().get("updated_at")
    return value if isinstance(value, str) else None


def _published(row: dict[str, Any], name: str) -> bool:
    """A edição trouxe esse campo para o curso? (as edições em PDF só têm parte das tabelas)"""
    val = row.get(name)
    if name in {"pcd", "bolsas_pesquisa"}:
        return isinstance(val, int) and not isinstance(val, bool)
    return isinstance(val, (list, dict))


def _pair(row: dict[str, Any], name: str) -> tuple[int, int]:
    value = row.get(name)
    if isinstance(value, list) and len(value) >= 2:
        return int(value[0] or 0), int(value[1] or 0)
    return 0, 0


def _total(row: dict[str, Any], name: str) -> int:
    value = row.get(name)
    if isinstance(value, list) and len(value) >= 3:
        return int(value[2] or 0)
    return 0


def course_key(row: dict[str, Any]) -> str:
    return f"{row.get('nome')}|{row.get('grau')}|{row.get('turno')}"


def movement_published(courses: list[dict[str, Any]]) -> bool:
    """A edição publicou os desligamentos?"""
    moved = sum(sum(_pair(row, "desligados")) for row in courses)
    registered = sum(_pair(row, "registrados")[0] for row in courses)
    return registered > 0 and moved / registered >= _MIN_MOVEMENT_SHARE


def year_numbers(
    row: dict[str, Any], *, preliminary: bool, movement: bool
) -> dict[str, Any]:
    """Os números de um curso num ano, já com as contas conferidas.

    O que a edição não publicou fica `None` (nunca 0): as edições em PDF trazem só ingresso,
    formados e, em alguns anos, ativos e trancados.
    """
    has_active = _published(row, "ativos")
    has_locked = _published(row, "trancados")
    active_first, active_second = _pair(row, "ativos")
    locked_first, locked_second = _pair(row, "trancados")
    registered_first, _ = _pair(row, "registrados")
    # Na edição preliminar o 2º semestre ainda está andando: vale o 1º.
    use_first = preliminary or active_second == 0
    enrolled = (active_first if use_first else active_second) if has_active else None
    locked = (
        (locked_first if preliminary or locked_second == 0 else locked_second)
        if has_locked
        else None
    )
    entrants = _total(row, "ingressantes") if _published(row, "ingressantes") else None
    graduates = _total(row, "formados") if _published(row, "formados") else None
    has_left = movement and not preliminary and _published(row, "desligados")
    left = sum(_pair(row, "desligados")) if has_left else None
    both = entrants is not None and graduates is not None
    # Ingresso conjunto: os ingressantes ficam em outra linha (ex.: ABI) e os formados aqui.
    joint = both and entrants < _MIN_ENTRANTS_FOR_RATIO and graduates > 0
    consistent = not (
        (both and (joint or graduates > 2 * entrants))
        or (
            enrolled is not None
            and entrants is not None
            and enrolled > 15 * max(entrants, 1)
        )
    )
    # Pode passar de 100: formados vêm de turmas antigas, e um curso que encolheu forma mais gente
    # do que recebe. Só some quando os números não fecham (ingresso conjunto, formados > 2x).
    ratio = (
        round(graduates / entrants * 100, 2)
        if both and consistent and entrants >= _MIN_ENTRANTS_FOR_RATIO
        else None
    )
    evasion = (
        round(left / registered_first * 100, 2)
        if left is not None and registered_first > 0 and left <= registered_first
        else None
    )
    return {
        "ingressantes": entrants,
        "matriculados": enrolled,
        "concluintes": graduates,
        "trancados": locked,
        "desvinculados": left,
        "taxa_sucesso": ratio,
        "taxa_evasao": evasion,
        "preliminar": preliminary,
        "confiavel": consistent,
        "ingresso_vias": row.get("ingresso_vias")
        if isinstance(row.get("ingresso_vias"), dict)
        else None,
        "disciplinas": row.get("disciplinas")
        if isinstance(row.get("disciplinas"), dict)
        else None,
        "inclusao": row.get("inclusao")
        if isinstance(row.get("inclusao"), dict)
        else None,
        "pcd": row.get("pcd") if _published(row, "pcd") else None,
        "bolsas_pesquisa": row.get("bolsas_pesquisa")
        if _published(row, "bolsas_pesquisa")
        else None,
    }


def _editions() -> list[tuple[int, dict[str, Any]]]:
    raw = load().get("edicoes")
    if not isinstance(raw, dict):
        return []
    editions = []
    for year, edition in raw.items():
        if isinstance(edition, dict) and str(year).isdigit():
            editions.append((int(year), edition))
    return sorted(editions)


_SERIES_CACHE: tuple[Any, dict[str, dict[int, dict[str, Any]]]] | None = None


def _joint(row: dict[str, Any]) -> bool:
    entrants = _total(row, "ingressantes")
    return (
        _published(row, "ingressantes")
        and entrants < _MIN_ENTRANTS_FOR_RATIO
        and _total(row, "formados") > 0
    )


def _areas(courses: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Ingresso conjunto: cada curso aponta para a linha ABI (área básica) da mesma família.

    A família é o nome da ABI (ex.: "Engenharia") e os cursos com esse começo de nome que não
    têm ingresso próprio. Os números da área somam a ABI e todos esses cursos.
    """
    result: dict[str, dict[str, Any]] = {}
    for abi in (row for row in courses if row.get("grau") == "ABI"):
        family = _norm(abi.get("nome"))
        if not family or _total(abi, "ingressantes") <= 0:
            continue
        members = [
            row
            for row in courses
            if row is not abi
            and row.get("grau") != "ABI"
            and (
                _norm(row.get("nome")) == family
                or _norm(row.get("nome")).startswith(family + " ")
            )
            and _joint(row)
        ]
        if not members:
            continue
        rows = [abi, *members]
        entrants = _total(abi, "ingressantes")
        graduates = sum(_total(row, "formados") for row in rows)
        enrolled = (
            sum(_pair(row, "ativos")[1] or _pair(row, "ativos")[0] for row in rows)
            if all(_published(row, "ativos") for row in rows)
            else None
        )
        area: dict[str, Any] = {
            "area": str(abi.get("nome")),
            "cursos_area": len(members),
            "ingressantes_area": entrants,
            "concluintes_area": graduates,
            "matriculados_area": enrolled,
            "taxa_sucesso_area": round(graduates / entrants * 100, 2)
            if entrants >= _MIN_ENTRANTS_FOR_RATIO and graduates <= 2 * entrants
            else None,
        }
        if isinstance(abi.get("ingresso_vias"), dict):
            area["ingresso_vias_area"] = abi["ingresso_vias"]
        for row in members:
            result[course_key(row)] = area
    return result


def series_by_key() -> dict[str, dict[int, dict[str, Any]]]:
    """Por curso (nome|grau|turno), o que cada ano publicou. Calculado uma vez por versão dos dados."""
    global _SERIES_CACHE
    load()
    if _SERIES_CACHE is not None and _SERIES_CACHE[0] == _CACHE_KEY:
        return _SERIES_CACHE[1]
    result: dict[str, dict[int, dict[str, Any]]] = {}
    for year, edition in _editions():
        courses = [row for row in edition.get("cursos") or [] if isinstance(row, dict)]
        movement = movement_published(courses)
        preliminary = bool(edition.get("preliminar"))
        areas = _areas(courses)
        for row in courses:
            numbers = year_numbers(row, preliminary=preliminary, movement=movement)
            if area := areas.get(course_key(row)):
                numbers.update(area)
            result.setdefault(course_key(row), {})[year] = numbers
    _SERIES_CACHE = (_CACHE_KEY, result)
    return result


def _sum(values: list[int | None]) -> int | None:
    present = [v for v in values if v is not None]
    return sum(present) if present else None


def _sum_dict_fields(
    items: list[dict[str, Any] | None], keys: tuple[str, ...]
) -> dict[str, int] | None:
    present = [item for item in items if isinstance(item, dict)]
    if not present:
        return None
    return {key: sum(int(item.get(key) or 0) for item in present) for key in keys}


def _aggregate_disciplines(items: list[dict[str, Any] | None]) -> dict[str, Any] | None:
    present = [
        item for item in items if isinstance(item, dict) and item.get("matriculas")
    ]
    if not present:
        return None
    matriculas = sum(int(item.get("matriculas") or 0) for item in present)
    aprovados = sum(int(item.get("aprovados") or 0) for item in present)
    has_rep = all(item.get("reprovados") is not None for item in present)
    has_tranc = all(item.get("trancados") is not None for item in present)
    reprovados = sum(int(item["reprovados"]) for item in present) if has_rep else None
    trancados = sum(int(item["trancados"]) for item in present) if has_tranc else None
    out: dict[str, Any] = {"matriculas": matriculas, "aprovados": aprovados}
    if reprovados is not None:
        out["reprovados"] = reprovados
    if trancados is not None:
        out["trancados"] = trancados
    if reprovados is not None and trancados is not None and matriculas > 0:
        out["taxa_aprovacao"] = round(aprovados / matriculas * 100, 2)
        out["taxa_reprovacao"] = round(reprovados / matriculas * 100, 2)
        out["taxa_trancamento"] = round(trancados / matriculas * 100, 2)
    else:
        weighted = [
            (item["matriculas"], item["taxa_aprovacao"])
            for item in present
            if item.get("taxa_aprovacao") is not None
        ]
        if weighted:
            w_total = sum(m for m, _ in weighted)
            out["taxa_aprovacao"] = round(sum(m * t for m, t in weighted) / w_total, 2)
        r_weighted = [
            (item["matriculas"], item["taxa_reprovacao"])
            for item in present
            if item.get("taxa_reprovacao") is not None
        ]
        if r_weighted:
            rw_total = sum(m for m, _ in r_weighted)
            out["taxa_reprovacao"] = round(
                sum(m * t for m, t in r_weighted) / rw_total, 2
            )
    return out


def national_flow() -> list[dict[str, Any]]:
    """Totais da UnB por ano (todos os cursos de graduação do Anuário).

    Cada total soma só os cursos que publicaram aquele campo; ano sem o campo fica `None`.
    """
    flow = []
    for year, edition in _editions():
        courses = [row for row in edition.get("cursos") or [] if isinstance(row, dict)]
        if not courses:
            continue
        movement = movement_published(courses)
        preliminary = bool(edition.get("preliminar"))
        numbers = [
            year_numbers(row, preliminary=preliminary, movement=movement)
            for row in courses
        ]
        entrants = _sum([item["ingressantes"] for item in numbers])
        graduates = _sum([item["concluintes"] for item in numbers])
        left = _sum([item["desvinculados"] for item in numbers])
        registered = sum(_pair(row, "registrados")[0] for row in courses)
        published = movement and not preliminary and left is not None
        flow.append(
            {
                "ano": year,
                "ingressantes": entrants,
                "matriculados": _sum([item["matriculados"] for item in numbers]),
                "concluintes": graduates,
                "trancados": _sum([item["trancados"] for item in numbers]),
                "evadidos": left if published else None,
                "taxa_formacao": round(graduates / entrants * 100, 2)
                if entrants and graduates is not None
                else None,
                "taxa_evasao": (
                    round(left / registered * 100, 2)
                    if published and registered
                    else None
                ),
                "preliminar": preliminary,
                "evasao_publicada": published,
                "ingresso_vias": _sum_dict_fields(
                    [item["ingresso_vias"] for item in numbers],
                    ("vestibular", "pas", "enem", "outras", "total"),
                ),
                "disciplinas": _aggregate_disciplines(
                    [item["disciplinas"] for item in numbers]
                ),
                "inclusao": _sum_dict_fields(
                    [item["inclusao"] for item in numbers],
                    ("ppi", "renda", "pcd", "escola_publica", "total"),
                ),
                "pcd": _sum([item["pcd"] for item in numbers]),
                "bolsas_pesquisa": _sum([item["bolsas_pesquisa"] for item in numbers]),
            }
        )
    return flow


def _raw_key(row: dict[str, Any]) -> tuple[int, int, int, int]:
    return (
        _total(row, "ingressantes"),
        _total(row, "formados"),
        _pair(row, "ativos")[1],
        _pair(row, "trancados")[1],
    )


def bridge(snapshot_courses: list[Any]) -> dict[str, str]:
    """Liga cada curso do catálogo (slug) à sua linha no Anuário.

    O catálogo do Tamburetei já casou os cursos pelo nome; aqui só se reaproveita esse casamento:
    os números do último ano dele precisam bater com uma linha única do Anuário daquele ano.
    """
    editions = dict(_editions())
    by_year: dict[int, dict[tuple[int, int, int, int], list[dict[str, Any]]]] = {}
    for year, edition in editions.items():
        index: dict[tuple[int, int, int, int], list[dict[str, Any]]] = {}
        for row in edition.get("cursos") or []:
            if isinstance(row, dict):
                index.setdefault(_raw_key(row), []).append(row)
        by_year[year] = index
    result: dict[str, str] = {}
    for course in snapshot_courses:
        if not isinstance(course, dict) or not course.get("slug"):
            continue
        history = sorted(
            (m for m in course.get("metricas_historicas") or [] if isinstance(m, dict)),
            key=lambda m: -(m.get("ano") or 0),
        )
        for metrics in history:
            index = by_year.get(int(metrics.get("ano") or 0))
            if index is None:
                continue
            key = (
                int(metrics.get("ingressantes") or 0),
                int(metrics.get("concluintes") or 0),
                int(metrics.get("matriculados") or 0),
                int(metrics.get("trancados") or 0),
            )
            rows = index.get(key, [])
            if len(rows) == 1:
                result[str(course["slug"])] = course_key(rows[0])
            break
    return _by_name(snapshot_courses, result)


def _norm(text: Any) -> str:
    ascii_text = (
        unicodedata.normalize("NFKD", str(text or ""))
        .encode("ascii", "ignore")
        .decode()
    )
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.lower()).strip()


_DEGREE_LETTER = {
    "bacharelado": "B",
    "engenheiro": "B",
    "licenciatura": "L",
}
_SHIFT_GROUP = {
    "diurno": "dia",
    "integral": "dia",
    "matutino": "dia",
    "vespertino": "dia",
    "noturno": "noite",
    "a distancia": "ead",
    "ead": "ead",
}


def _by_name(snapshot_courses: list[Any], matched: dict[str, str]) -> dict[str, str]:
    """Cursos que os números não ligaram (o catálogo não tem histórico deles) entram pelo nome.

    Só vale quando o casamento é de um para um: mesmo nome, mesmo grau, turno compatível
    (Diurno ≈ Integral) e uma linha do Anuário que mais ninguém reivindica. Em dúvida, não liga.
    """
    series = series_by_key()
    taken = set(matched.values())
    by_name: dict[str, list[str]] = {}
    for key in series:
        by_name.setdefault(_norm(key.split("|")[0]), []).append(key)
    wanted: dict[str, list[str]] = {}
    for course in snapshot_courses:
        if not isinstance(course, dict) or not course.get("slug"):
            continue
        slug = str(course["slug"])
        if slug in matched:
            continue
        letter = _DEGREE_LETTER.get(_norm(course.get("grau")))
        group = _SHIFT_GROUP.get(_norm(course.get("turno")))
        family = by_name.get(_norm(course.get("nome")), [])
        if any(key.split("|")[1] == "ABI" for key in family):
            continue  # ingresso conjunto: os ingressantes ficam na linha da área básica
        candidates = [
            key
            for key in family
            if key not in taken
            and letter is not None
            and key.split("|")[1] == letter
            and _SHIFT_GROUP.get(_norm(key.split("|")[2])) == group
        ]
        if len(candidates) == 1:
            wanted.setdefault(candidates[0], []).append(slug)
    result = dict(matched)
    for key, slugs in wanted.items():
        if len(slugs) == 1:
            result[slugs[0]] = key
    return result
