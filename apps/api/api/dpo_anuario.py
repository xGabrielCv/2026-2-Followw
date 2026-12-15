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
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_PATH = ROOT / ".local" / "data" / "dpo" / "anuario.json"
DPO_PATH = _DEFAULT_PATH

_CACHE_KEY: tuple[Path, int, int] | None = None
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


def load() -> dict[str, Any]:
    global _CACHE_KEY, _CACHE_DATA
    path = resolve_path()
    try:
        stat = path.stat()
    except OSError:
        return {}
    key = (path, stat.st_mtime_ns, stat.st_size)
    if _CACHE_KEY == key and _CACHE_DATA is not None:
        return _CACHE_DATA
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except OSError, ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    _CACHE_KEY, _CACHE_DATA = key, data
    return data


def available() -> bool:
    return bool(load().get("edicoes"))


def updated_at() -> str | None:
    value = load().get("updated_at")
    return value if isinstance(value, str) else None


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
    """Os números de um curso num ano, já com as contas conferidas."""
    active_first, active_second = _pair(row, "ativos")
    locked_first, locked_second = _pair(row, "trancados")
    registered_first, _ = _pair(row, "registrados")
    # Na edição preliminar o 2º semestre ainda está andando: vale o 1º.
    if preliminary or active_second == 0:
        enrolled, locked = active_first, locked_first
    else:
        enrolled, locked = active_second, locked_second
    entrants = _total(row, "ingressantes")
    graduates = _total(row, "formados")
    left = sum(_pair(row, "desligados"))
    # Ingresso conjunto: os ingressantes ficam em outra linha (ex.: ABI) e os formados aqui.
    joint = entrants < _MIN_ENTRANTS_FOR_RATIO and graduates > 0
    consistent = (
        not joint and graduates <= 2 * entrants and enrolled <= 15 * max(entrants, 1)
    )
    ratio = (
        round(graduates / entrants * 100, 2)
        if entrants >= _MIN_ENTRANTS_FOR_RATIO and graduates <= entrants
        else None
    )
    evasion = (
        round(left / registered_first * 100, 2)
        if movement
        and not preliminary
        and registered_first > 0
        and left <= registered_first
        else None
    )
    return {
        "ingressantes": entrants,
        "matriculados": enrolled,
        "concluintes": graduates,
        "trancados": locked,
        "desvinculados": left if movement and not preliminary else None,
        "taxa_sucesso": ratio,
        "taxa_evasao": evasion,
        "preliminar": preliminary,
        "confiavel": consistent,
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


def series_by_key() -> dict[str, dict[int, dict[str, Any]]]:
    """Por curso (nome|grau|turno), o que cada ano publicou."""
    result: dict[str, dict[int, dict[str, Any]]] = {}
    for year, edition in _editions():
        courses = [row for row in edition.get("cursos") or [] if isinstance(row, dict)]
        movement = movement_published(courses)
        preliminary = bool(edition.get("preliminar"))
        for row in courses:
            result.setdefault(course_key(row), {})[year] = year_numbers(
                row, preliminary=preliminary, movement=movement
            )
    return result


def national_flow() -> list[dict[str, Any]]:
    """Totais da UnB por ano (todos os cursos de graduação do Anuário)."""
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
        entrants = sum(item["ingressantes"] for item in numbers)
        graduates = sum(item["concluintes"] for item in numbers)
        enrolled = sum(item["matriculados"] for item in numbers)
        registered = sum(_pair(row, "registrados")[0] for row in courses)
        left = sum(item["desvinculados"] or 0 for item in numbers)
        flow.append(
            {
                "ano": year,
                "ingressantes": entrants,
                "matriculados": enrolled,
                "concluintes": graduates,
                "trancados": sum(item["trancados"] for item in numbers),
                "evadidos": left if movement and not preliminary else 0,
                "taxa_formacao": round(graduates / entrants * 100, 2)
                if entrants
                else None,
                "taxa_evasao": (
                    round(left / registered * 100, 2)
                    if movement and not preliminary and registered
                    else None
                ),
                "preliminar": preliminary,
                "evasao_publicada": movement and not preliminary,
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
    return result
