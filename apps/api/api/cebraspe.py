"""Leitor local e somente leitura dos boletins oficiais coletados do Cebraspe.

Lê `.local/data/cebraspe/catalog.json` (gerado por `scripts/sync_cebraspe.py`) e mantém
configuração de fontes oficiais extras em `.local/data/cebraspe/sources.json` (fora do Git).
Nunca consulta a rede em requisições públicas nem grava dados pessoais no banco.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from api import dpo_anuario

_DEFAULT_DIR = Path(__file__).resolve().parents[3] / ".local" / "data" / "cebraspe"
ALLOWED_HOSTS = frozenset(
    {
        "cebraspe.org.br",
        "www.cebraspe.org.br",
        "cdn.cebraspe.org.br",
        "apis.cebraspe.org.br",
    }
)
ALLOWED_SUFFIXES = (".cebraspe.org.br", ".unb.br")

_CACHE_KEY: tuple[Path, int, int] | None = None
_CACHE_DATA: dict[str, Any] | None = None


def resolve_data_dir() -> Path:
    configured = os.environ.get("CEBRASPE_DATA_DIR", "").strip()
    return Path(configured) if configured else _DEFAULT_DIR


def resolve_catalog_path() -> Path:
    return resolve_data_dir() / "catalog.json"


def resolve_sources_path() -> Path:
    return resolve_data_dir() / "sources.json"


def validate_official_url(url: str) -> str:
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme != "https"
        or parsed.username is not None
        or parsed.password is not None
        or not host
    ):
        raise ValueError(
            "Envie um endereço HTTPS oficial válido do Cebraspe ou da UnB."
        )
    if host not in ALLOWED_HOSTS and not any(
        host.endswith(s) for s in ALLOWED_SUFFIXES
    ):
        raise ValueError(
            "Apenas domínios oficiais do Cebraspe (.cebraspe.org.br) ou da UnB (.unb.br) são permitidos."
        )
    return cleaned


def load_catalog() -> dict[str, Any]:
    global _CACHE_KEY, _CACHE_DATA
    path = resolve_catalog_path()
    try:
        stat = path.stat()
    except OSError:
        return {}
    key = (path, stat.st_mtime_ns, stat.st_size)
    if _CACHE_KEY == key and _CACHE_DATA is not None:
        return _CACHE_DATA
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}
    except OSError, ValueError:
        return {}
    _CACHE_KEY = key
    _CACHE_DATA = raw
    return raw


def snapshot_version() -> str:
    path = resolve_catalog_path()
    try:
        stat = path.stat()
    except OSError:
        return "none"
    return f"{stat.st_mtime_ns}:{stat.st_size}"


def load_extra_sources() -> list[dict[str, str]]:
    path = resolve_sources_path()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except OSError, ValueError:
        return []
    if not isinstance(raw, list):
        return []
    cleaned: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict) or not item.get("url"):
            continue
        cleaned.append(
            {
                "kind": str(item.get("kind") or "pas").lower(),
                "label": str(item.get("label") or "").strip(),
                "url": str(item.get("url") or "").strip(),
            }
        )
    return cleaned


def save_extra_sources(items: list[dict[str, str]]) -> list[dict[str, str]]:
    normalized: list[dict[str, str]] = []
    for item in items:
        kind = str(item.get("kind") or "").strip().lower()
        if kind not in {"pas", "vestibular", "enem"}:
            raise ValueError(
                "Tipo de fonte Cebraspe inválido (use pas, vestibular ou enem)."
            )
        label = str(item.get("label") or "").strip()[:32]
        url = validate_official_url(str(item.get("url") or ""))
        normalized.append({"kind": kind, "label": label, "url": url})
    directory = resolve_data_dir()
    directory.mkdir(parents=True, exist_ok=True)
    target = resolve_sources_path()
    handle, temp = tempfile.mkstemp(dir=directory, suffix=".tmp")
    with os.fdopen(handle, "w", encoding="utf-8") as fp:
        json.dump(normalized, fp, ensure_ascii=False, indent=2)
    os.replace(temp, target)
    return normalized


@lru_cache(maxsize=32_768)
def _cebraspe_name_matches(
    followw_canon: str, item_canon: str, *, item_raw: str, canon_degree: str | None
) -> bool:
    if followw_canon == item_canon:
        return True
    # Cebraspe publica "Gestão de Agronegócio" (singular) para "GESTÃO DE AGRONEGÓCIOS".
    f_clean = re.sub(r"^licenciatura em ", "", followw_canon).strip()
    i_clean = re.sub(r"^licenciatura em ", "", item_canon).strip()
    i_clean = re.sub(r"\s+licenciatura$", "", i_clean).strip()
    i_clean = re.sub(r"\s+ciclo basico$", "", i_clean).strip()
    if f_clean == i_clean:
        return True
    if f_clean.replace("agronegocios", "agronegocio") == i_clean.replace(
        "agronegocios", "agronegocio"
    ):
        return True
    # Bacharelado em Música (17 instrumentos) entra no boletim como "Música (Bacharelado)".
    if (
        f_clean.startswith("musica ")
        and i_clean == "musica"
        and canon_degree in {None, "bacharelado"}
    ):
        return True
    # Ciências Sociais - Antropologia / Sociologia entra agrupado como Antropologia / Sociologia.
    if f_clean in {
        "ciencias sociais antropologia",
        "ciencias sociais sociologia",
    } and i_clean.startswith("ciencias sociais"):
        return True
    # Educação do Campo (FUP): Cebraspe agrupa Linguagens, Matemática e Ciências da Natureza.
    if f_clean.startswith("educacao do campo") and i_clean.startswith(
        "educacao do campo"
    ):
        if "matematica" in f_clean and "natureza" in f_clean and "natureza" in i_clean:
            return True
        return (
            f_clean.removeprefix("educacao do campo").strip()
            == i_clean.removeprefix("educacao do campo").strip()
        )
    return "sinais brasileira" in f_clean and (
        "sinais brasileira" in item_raw or "libras" in item_raw
    )


def match_record(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
    source: dict[str, Any],
) -> dict[str, Any] | None:
    if modality and dpo_anuario._normalize_term(modality) in {"a distancia", "ead"}:
        return None
    campus = dpo_anuario.canonical_campus(f"{unit_code or ''} {unit_name or ''}")
    canon_name = dpo_anuario.canonical_course_name(name)
    canon_shift = dpo_anuario.canonical_shift(shift)
    canon_degree = dpo_anuario.canonical_degree(canon_name, degree)

    exact: list[dict[str, Any]] = []
    same_name_shift: list[dict[str, Any]] = []
    for item in source.get("registros") or []:
        if not isinstance(item, dict):
            continue
        if dpo_anuario.canonical_campus(str(item.get("campus") or "")) != campus:
            continue
        if (
            canon_shift
            and dpo_anuario.canonical_shift(str(item.get("turno") or "")) != canon_shift
        ):
            continue
        item_raw = dpo_anuario._normalized_name(str(item.get("nome") or ""))
        item_name = dpo_anuario.canonical_course_name(str(item.get("nome") or ""))
        is_joint = (
            bool(item.get("ingressoConjunto"))
            and canon_name in dpo_anuario.ENGENHARIAS_FCTE
        )
        if not is_joint and not _cebraspe_name_matches(
            canon_name, item_name, item_raw=item_raw, canon_degree=canon_degree
        ):
            continue
        same_name_shift.append(item)
        graus = [str(g) for g in (item.get("graus") or [])]
        if not canon_degree or any(
            dpo_anuario._normalize_term(g) == canon_degree for g in graus
        ):
            exact.append(item)

    if len(exact) == 1:
        return exact[0]
    if not exact and not canon_degree and len(same_name_shift) == 1:
        return same_name_shift[0]
    # Alguns cursos únicos no campus+turno aparecem com "Ciclo Básico" ou apenas Bacharelado/Licenciatura combinado.
    if (
        not exact
        and len(same_name_shift) == 1
        and any(len(r.get("graus") or []) > 1 for r in same_name_shift)
    ):
        return same_name_shift[0]
    return None


def pas_cycles_for_course(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    catalog = load_catalog()
    out: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for source in catalog.get("pas_cycles") or []:
        if not isinstance(source, dict) or source.get("status") != "ok":
            continue
        rec = match_record(
            name=name,
            shift=shift,
            degree=degree,
            modality=modality,
            unit_code=unit_code,
            unit_name=unit_name,
            source=source,
        )
        if rec is not None:
            out.append((source, rec))
    return out


def vestibular_for_course(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    catalog = load_catalog()
    out: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for source in catalog.get("vestibular_editions") or []:
        if not isinstance(source, dict) or source.get("status") != "ok":
            continue
        rec = match_record(
            name=name,
            shift=shift,
            degree=degree,
            modality=modality,
            unit_code=unit_code,
            unit_name=unit_name,
            source=source,
        )
        if rec is not None:
            out.append((source, rec))
    return out


def enem_status_list() -> list[dict[str, Any]]:
    catalog = load_catalog()
    out: list[dict[str, Any]] = []
    for item in catalog.get("enem_editions") or []:
        if not isinstance(item, dict):
            continue
        out.append(
            {
                "edicao": str(item.get("edicao") or ""),
                "ano": int(item.get("ano") or 0),
                "url": str(item.get("url") or ""),
                "status": str(item.get("status") or "sem_tabela_corte"),
                "observacao": str(item.get("observacao") or ""),
                "cursos": len(item.get("registros") or []),
            }
        )
    return out


def pas_parameters() -> dict[str, Any]:
    """Parâmetros oficiais do PAS (média e desvio-padrão por subprograma/etapa/parte) do Cebraspe."""
    catalog = load_catalog()
    raw_params = [
        item
        for item in (catalog.get("pas_parameters") or [])
        if isinstance(item, dict) and item.get("ciclo")
    ]
    subprogramas = [
        item
        for item in (catalog.get("subprogramas_pas") or [])
        if isinstance(item, dict) and item.get("ciclo")
    ]
    return {
        "updated_at": catalog.get("updated_at"),
        "pas_parameters": raw_params,
        "subprogramas_pas": subprogramas,
    }


def zero_vacancy_cycles_for_course(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
) -> list[dict[str, Any]]:
    """Lista ciclos em que o curso constou apenas na tabela de 0 selecionados / vagas não preenchidas."""
    if modality and dpo_anuario._normalize_term(modality) in {"a distancia", "ead"}:
        return []
    campus = dpo_anuario.canonical_campus(f"{unit_code or ''} {unit_name or ''}")
    canon_name = dpo_anuario.canonical_course_name(name)
    canon_shift = dpo_anuario.canonical_shift(shift)
    canon_degree = dpo_anuario.canonical_degree(canon_name, degree)
    catalog = load_catalog()
    hits: list[dict[str, Any]] = []
    for source in catalog.get("pas_cycles") or []:
        if not isinstance(source, dict):
            continue
        zeros = source.get("vagas_zeradas") or []
        if not zeros:
            continue
        fake_source = {"registros": zeros}
        matched = match_record(
            name=name,
            shift=shift,
            degree=canon_degree or degree,
            modality=modality,
            unit_code=unit_code,
            unit_name=unit_name,
            source=fake_source,
        )
        if matched is None:
            # Alguns registros de vagas_zeradas vêm sem `graus`; compara campus+turno+nome diretamente.
            for item in zeros:
                if not isinstance(item, dict):
                    continue
                if (
                    dpo_anuario.canonical_campus(str(item.get("campus") or ""))
                    != campus
                ):
                    continue
                if (
                    canon_shift
                    and dpo_anuario.canonical_shift(str(item.get("turno") or ""))
                    != canon_shift
                ):
                    continue
                if _cebraspe_name_matches(
                    canon_name,
                    dpo_anuario.canonical_course_name(str(item.get("nome") or "")),
                    item_raw=dpo_anuario._normalized_name(str(item.get("nome") or "")),
                    canon_degree=canon_degree,
                ):
                    matched = item
                    break
        if matched is not None:
            hits.append(
                {
                    "ciclo": str(source.get("ciclo") or ""),
                    "url": str(source.get("url") or ""),
                    "vagas_ofertadas": matched.get("vagas_ofertadas"),
                    "selecionados": matched.get("selecionados", 0),
                    "vagas_nao_preenchidas": matched.get("vagas_nao_preenchidas"),
                }
            )
    return hits


def overview() -> dict[str, Any]:
    catalog = load_catalog()
    return {
        "updated_at": catalog.get("updated_at"),
        "content_hash": catalog.get("content_hash"),
        "pas_cycles": [
            {
                "ciclo": str(item.get("ciclo") or ""),
                "status": str(item.get("status") or "ok"),
                "cursos": len(item.get("registros") or []),
                "demanda_cursos": sum(
                    1
                    for r in (item.get("registros") or [])
                    if isinstance(r, dict) and r.get("demanda_total") is not None
                ),
                "vagas_cursos": sum(
                    1
                    for r in (item.get("registros") or [])
                    if isinstance(r, dict) and r.get("vagas_ofertadas") is not None
                ),
                "url": str(item.get("url") or ""),
            }
            for item in (catalog.get("pas_cycles") or [])
            if isinstance(item, dict)
        ],
        "pas_parameters": [
            {
                "ciclo": str(p.get("ciclo") or ""),
                "fonte_parametros": str(p.get("fonte_parametros") or ""),
                "etapas": sorted((p.get("etapas") or {}).keys()),
                "n_candidatos": p.get("n_candidatos"),
            }
            for p in (catalog.get("pas_parameters") or [])
            if isinstance(p, dict)
        ],
        "vestibular_editions": [
            {
                "edicao": str(item.get("edicao") or ""),
                "ano": int(item.get("ano") or 0),
                "status": str(item.get("status") or ""),
                "cursos": len(item.get("registros") or []),
                "url": str(item.get("url") or ""),
                "observacao": item.get("observacao"),
            }
            for item in (catalog.get("vestibular_editions") or [])
            if isinstance(item, dict)
        ],
        "enem_editions": enem_status_list(),
        "subprogramas_pas": catalog.get("subprogramas_pas") or [],
        "extra_sources": load_extra_sources(),
    }


def match_diagnostics(courses: list[dict[str, Any]]) -> dict[str, Any]:
    """Diagnostica quantos cursos presenciais do Followw encontram corte no Cebraspe direto."""
    catalog = load_catalog()
    pas_sources = [
        item
        for item in (catalog.get("pas_cycles") or [])
        if isinstance(item, dict) and item.get("registros")
    ]
    vest_sources = [
        item
        for item in (catalog.get("vestibular_editions") or [])
        if isinstance(item, dict) and item.get("registros")
    ]
    eligible = 0
    matched_pas = 0
    matched_vest = 0
    unmatched: list[dict[str, Any]] = []
    for course in courses:
        modality = str(course.get("modality") or "")
        if dpo_anuario._normalize_term(modality) in {"a distancia", "ead"}:
            continue
        eligible += 1
        common = {
            "name": str(course.get("name") or ""),
            "shift": course.get("shift"),
            "degree": course.get("degree"),
            "modality": modality,
            "unit_code": course.get("unit_code"),
            "unit_name": course.get("unit_name"),
        }
        has_pas = any(
            match_record(**common, source=src) is not None for src in pas_sources
        )
        has_vest = any(
            match_record(**common, source=src) is not None for src in vest_sources
        )
        if has_pas:
            matched_pas += 1
        if has_vest:
            matched_vest += 1
        if not has_pas and not has_vest:
            unmatched.append(
                {
                    "id": course.get("id"),
                    "name": common["name"],
                    "unit": course.get("unit_code") or "—",
                    "shift": course.get("shift") or "—",
                    "degree": course.get("degree") or "—",
                }
            )
    return {
        "eligible": eligible,
        "matched_pas": matched_pas,
        "matched_vestibular": matched_vest,
        "unmatched": len(unmatched),
        "unmatched_items": unmatched[:50],
    }
