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
from functools import lru_cache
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

# Campos com um número só por curso; os outros são listas ou mapas por semestre e via.
_COUNTS = ("pcd", "bolsas_pesquisa")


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
        courses = edition_courses(edition)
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
    if name in _COUNTS:
        return isinstance(val, int) and not isinstance(val, bool)
    return isinstance(val, (list, dict))


def edition_courses(edition: dict[str, Any]) -> list[dict[str, Any]]:
    """Os cursos da edição, sem a coluna que veio inteira zerada.

    A edição preliminar publica as tabelas de PcD e de bolsas antes de preencher: zero em todos os
    cursos da UnB é tabela vazia, não o número.
    """
    courses = [row for row in edition.get("cursos") or [] if isinstance(row, dict)]
    empty = {name for name in _COUNTS if not any(row.get(name) for row in courses)}
    return [
        {name: value for name, value in row.items() if name not in empty}
        for row in courses
    ]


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


# O casamento compara cada curso com cada linha de cada boletim: são poucos textos, lidos centenas
# de milhares de vezes. Sem guardar o resultado, montar o catálogo parava a API por 1,5 s.
@lru_cache(maxsize=8192)
def _folded(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    without_accents = "".join(
        ch for ch in decomposed if unicodedata.category(ch) != "Mn"
    )
    return without_accents.lower().strip()


@lru_cache(maxsize=8192)
def _folded_name(text: str) -> str:
    cleaned = re.sub(r"[–—.,/-]", " ", _folded(text))
    return re.sub(r"\s+", " ", cleaned).strip()


def _normalize_term(value: Any) -> str:
    return _folded(str(value or ""))


def _normalized_name(value: Any) -> str:
    return _folded_name(str(value or ""))


ENGENHARIAS_FCTE = frozenset(
    {
        "engenharia",
        "engenharia de software",
        "engenharia aeroespacial",
        "engenharia automotiva",
        "engenharia de energia",
        "engenharia eletronica",
    }
)

_NAME_ALIASES: dict[str, str] = {
    "artes visuais": "artes plasticas",
    "artes cenicas interpretacao teatral": "artes cenicas",
    "ciencias sociais c sociais": "ciencias sociais",
    "ciencias sociais latino americanas": "ciencias sociais",
    "ciencias sociais antropologia sociologia": "ciencias sociais",
    "comunicacao social audiovisual": "comunicacao social audiovisual",
    "comunicacao social comunicacao organizacional": "comunicacao organizacional",
    "comunicacao social jornalismo": "comunicacao social jornalismo",
    "jornalismo": "comunicacao social jornalismo",
    "comunicacao social public propaganda": "comunicacao social publicidade e propaganda",
    "comunicacao social publicidade e propaganda": "comunicacao social publicidade e propaganda",
    "design programacao visual": "design",
    "design projeto do produto": "design",
    "educacao do campo ciencias da natureza": "educacao do campo",
    "educacao do campo ciencias da natureza e matematica": "educacao do campo",
    "educacao do campo linguagens artes e literatura": "educacao do campo",
    "educacao do campo matematica": "educacao do campo",
    "educacao fisica": "educacao fisica ciclo basico",
    "engenharia ambiental e sanitaria": "engenharia ambiental",
    "engenharia mecatronica controle e automacao": "engenharia mecatronica",
    "gestao de agronegocios": "gestao do agronegocio",
    "letras lingua e literatura japonesa": "letras japones",
    "lingua e literatura japonesa": "letras japones",
    "letras lingua espanhola e literatura espanhola e hispano americana": "letras espanhol",
    "lingua espanhola e literatura espanhola e hispano americana": "letras espanhol",
    "letras lingua francesa e respectiva literatura": "letras frances",
    "lingua francesa e respectiva literatura": "letras frances",
    "letras lingua inglesa e respectiva literatura": "letras ingles",
    "lingua inglesa e respectiva literatura": "letras ingles",
    "letras lingua portuguesa e respectiva literatura": "letras portugues",
    "lingua portuguesa e respectiva literatura": "letras portugues",
    "letras lingua estrang aplic": "linguas estrangeiras aplicadas msi",
    "linguas estrangeiras aplicadas": "linguas estrangeiras aplicadas msi",
    "letras portugues do brasil como seg lingua": "letras portugues do brasil como segunda lingua",
    "lingua de sinais brasileira portugues como segunda lingua": (
        "letras lingua de sinais brasileira portugues como segunda lingua"
    ),
}

_PROFESSIONAL_DEGREES: dict[str, str] = {
    "agronomia": "engenheiro agronomo",
    "arquitetura e urbanismo": "arquiteto e urbanista",
    "enfermagem": "enfermeiro",
    "engenharia ambiental": "engenheiro",
    "engenharia civil": "engenheiro civil",
    "engenharia eletrica": "engenheiro eletricista",
    "engenharia florestal": "engenheiro florestal",
    "engenharia mecanica": "engenheiro mecanico",
    "engenharia mecatronica": "engenheiro de controle e automacao",
    "geologia": "geologo",
    "medicina": "medico",
    "medicina veterinaria": "medico veterinario",
    "nutricao": "nutricionista",
    "odontologia": "cirurgiao dentista",
    "psicologia": "psicologo",
}


def canonical_course_name(value: Any) -> str:
    key = _normalized_name(value)
    return _NAME_ALIASES.get(key, key)


def canonical_campus(value: Any) -> str:
    return _campus(str(value or ""))


@lru_cache(maxsize=8192)
def _campus(text: str) -> str:
    combined = _folded(text)
    if re.search(r"\b(fcte|fga|gama)\b", combined):
        return "FCTE"
    if re.search(r"\b(fcts|fce|ceilandia)\b", combined):
        return "FCE"
    if re.search(r"\b(fup|planaltina)\b", combined):
        return "FUP"
    return "Darcy Ribeiro"


def canonical_shift(shift: Any) -> str | None:
    if not shift:
        return None
    key = _normalize_term(shift)
    if key in {"d", "diurno", "integral", "matutino", "vespertino"}:
        return "diurno"
    if key in {"n", "noturno"}:
        return "noturno"
    if key in {"a distancia", "ead"}:
        return "ead"
    return key


def canonical_degree(course_name: str, degree: Any) -> str | None:
    if not degree:
        return None
    normalized = _normalize_term(degree)
    if _PROFESSIONAL_DEGREES.get(course_name) == normalized:
        return "bacharelado"
    return normalized


_DEGREE_LETTERS = {
    "bacharelado": {"B", "B/L"},
    "engenheiro": {"B"},
    "licenciatura": {"L", "B/L"},
    "abi": {"ABI"},
    "area basica de ingresso": {"ABI"},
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


def _dpo_degree_matches(dpo_deg: str, wanted: str | None) -> bool:
    if wanted is None:
        return True
    allowed = _DEGREE_LETTERS.get(wanted)
    if allowed is None:
        return dpo_deg.upper() == wanted.upper()
    return dpo_deg.upper() in allowed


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
_META_CACHE: tuple[Any, dict[str, dict[str, str]]] | None = None


def _rebuild_series() -> tuple[
    dict[str, dict[int, dict[str, Any]]], dict[str, dict[str, str]]
]:
    global _SERIES_CACHE, _META_CACHE
    load()
    if (
        _SERIES_CACHE is not None
        and _META_CACHE is not None
        and _SERIES_CACHE[0] == _CACHE_KEY
    ):
        return _SERIES_CACHE[1], _META_CACHE[1]
    result: dict[str, dict[int, dict[str, Any]]] = {}
    meta: dict[str, dict[str, str]] = {}
    for year, edition in _editions():
        courses = edition_courses(edition)
        movement = movement_published(courses)
        preliminary = bool(edition.get("preliminar"))
        areas = _areas(courses)
        for row in courses:
            key = course_key(row)
            numbers = year_numbers(row, preliminary=preliminary, movement=movement)
            if area := areas.get(key):
                numbers.update(area)
            result.setdefault(key, {})[year] = numbers
            entry_meta = meta.setdefault(key, {})
            if row.get("campus"):
                entry_meta["campus"] = str(row["campus"])
            if row.get("unidade"):
                entry_meta["unidade"] = str(row["unidade"])
    _SERIES_CACHE = (_CACHE_KEY, result)
    _META_CACHE = (_CACHE_KEY, meta)
    return result, meta


def series_by_key() -> dict[str, dict[int, dict[str, Any]]]:
    """Por curso (nome|grau|turno), o que cada ano publicou. Calculado uma vez por versão dos dados."""
    return _rebuild_series()[0]


def course_meta_by_key() -> dict[str, dict[str, str]]:
    """Campus e unidade acadêmica de cada chave DPO."""
    return _rebuild_series()[1]


def match_followw_course(
    *,
    name: str,
    shift: str | None,
    unit_code: str | None,
    unit_name: str | None,
    degree: str | None = None,
    modality: str | None = None,
) -> str | None:
    """Casa diretamente um curso do catálogo do Followw com a chave do Anuário DPO, sem depender do Tamburetei."""
    series, meta = _rebuild_series()
    if not series:
        return None
    is_ead = bool(modality and _normalize_term(modality) in {"a distancia", "ead"})
    campus = canonical_campus(f"{unit_code or ''} {unit_name or ''}")
    canon_name = canonical_course_name(name)
    raw_norm = _normalized_name(name)
    canon_shift = canonical_shift(shift)
    shift_group = "ead" if is_ead else _SHIFT_GROUP.get(canon_shift or "")
    canon_deg = canonical_degree(canon_name, degree)

    def _find(
        *,
        require_degree: bool,
        require_shift: bool,
        require_campus: bool,
        allow_abi: bool = False,
    ) -> list[str]:
        hits: list[str] = []
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            dpo_shift_group = _SHIFT_GROUP.get(_norm(dpo_turno))
            if is_ead and dpo_shift_group != "ead":
                continue
            if not is_ead and dpo_shift_group == "ead":
                continue
            if dpo_grau == "ABI" and not allow_abi:
                continue
            row_campus = (meta.get(key) or {}).get("campus")
            if require_campus and row_campus and row_campus != campus:
                continue
            if require_shift and shift_group and dpo_shift_group != shift_group:
                continue
            dpo_raw = _normalized_name(dpo_nome)
            dpo_canon = canonical_course_name(dpo_nome)
            if dpo_raw != raw_norm and dpo_canon != canon_name:
                continue
            if (
                require_degree
                and canon_deg
                and not _dpo_degree_matches(dpo_grau, canon_deg)
            ):
                continue
            hits.append(key)
        return hits

    for params in (
        {"require_degree": True, "require_shift": True, "require_campus": True},
        {"require_degree": False, "require_shift": True, "require_campus": True},
        {"require_degree": True, "require_shift": False, "require_campus": True},
        {"require_degree": True, "require_shift": True, "require_campus": False},
        {"require_degree": False, "require_shift": False, "require_campus": True},
        {
            "require_degree": False,
            "require_shift": True,
            "require_campus": True,
            "allow_abi": True,
        },
    ):
        found = _find(**params)
        if len(found) == 1:
            return found[0]
        if len(found) > 1 and not params["require_degree"]:
            # Mesmo nome e turno divididos entre B/L: prefere chave que já tem séries recentes.
            recent = [k for k in found if max(series[k]) >= 2022]
            if len(recent) == 1:
                return recent[0]

    # EaD de Letras no DPO às vezes aparece agregado só como "Letras|L|A Distância".
    if is_ead and canon_name.startswith("letras "):
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            if (
                canonical_course_name(dpo_nome) == "letras"
                and _SHIFT_GROUP.get(_norm(dpo_turno)) == "ead"
                and _dpo_degree_matches(dpo_grau, canon_deg)
            ):
                return key

    # Saúde Coletiva Noturno (DSC / FS) aparece no Anuário como "Gestão de Saúde Coletiva".
    if (
        canon_name == "saude coletiva"
        and campus == "Darcy Ribeiro"
        and (shift_group in {None, "noite"})
    ):
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            if (
                canonical_course_name(dpo_nome) == "gestao de saude coletiva"
                and _SHIFT_GROUP.get(_norm(dpo_turno)) == "noite"
                and _dpo_degree_matches(dpo_grau, canon_deg)
            ):
                return key

    # Habilitações musicais (ex.: "Música - ClarinetA") casam com Música se não houver linha própria;
    # e Design ABI sem linha dedicada aproveita o irmão compatível.
    if canon_name.startswith("musica "):
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            row_campus = (meta.get(key) or {}).get("campus")
            if (
                canonical_course_name(dpo_nome) == "musica"
                and (not row_campus or row_campus == campus)
                and (
                    not shift_group or _SHIFT_GROUP.get(_norm(dpo_turno)) == shift_group
                )
                and _dpo_degree_matches(dpo_grau, canon_deg)
            ):
                return key
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            if canonical_course_name(dpo_nome) == "musica" and dpo_grau == "B":
                return key

    # Ingresso conjunto FCTE (Engenharia ABI) ou Design (ABI) se sem linha individual.
    if campus == "FCTE" and canon_name in ENGENHARIAS_FCTE:
        for key in series:
            dpo_nome, dpo_grau, dpo_turno = key.split("|", 2)
            row_campus = (meta.get(key) or {}).get("campus")
            if (
                dpo_grau == "ABI"
                and (row_campus is None or row_campus == "FCTE")
                and canonical_course_name(dpo_nome) == "engenharia"
                and _SHIFT_GROUP.get(_norm(dpo_turno)) == (shift_group or "dia")
            ):
                return key
    return None


def series_for_followw_course(
    *,
    name: str,
    shift: str | None,
    unit_code: str | None,
    unit_name: str | None,
    degree: str | None = None,
    modality: str | None = None,
    include_preliminary: bool = True,
) -> tuple[str | None, list[tuple[int, dict[str, Any]]]]:
    key = match_followw_course(
        name=name,
        shift=shift,
        unit_code=unit_code,
        unit_name=unit_name,
        degree=degree,
        modality=modality,
    )
    if key is None:
        return None, []
    series = series_by_key().get(key) or {}
    items = [
        (year, numbers)
        for year, numbers in sorted(series.items(), reverse=True)
        if include_preliminary or not numbers.get("preliminar")
    ]
    return key, items


def national_flow(*, include_preliminary: bool = True) -> list[dict[str, Any]]:
    """Totais da UnB por ano (todos os cursos de graduação do Anuário).

    Cada total soma só os cursos que publicaram aquele campo; ano sem o campo fica `None`.
    """
    flow = []
    for year, edition in _editions():
        preliminary = bool(edition.get("preliminar"))
        if not include_preliminary and preliminary:
            continue
        courses = edition_courses(edition)
        if not courses:
            continue
        movement = movement_published(courses)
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


# No resumo por campus, o que nenhum curso publicou fica `None`, nunca 0.
_CAMPUS_SUMS = ("ingressantes", "concluintes", "pcd", "bolsas_pesquisa")


def campus_radar(
    *,
    reference_year: int,
    evasion_year: int | None = None,
) -> list[dict[str, Any]]:
    """Resumo direto por campus (Darcy Ribeiro, FCTE, FCE, FUP) usando as unidades do Anuário DPO."""
    series, meta = _rebuild_series()
    if not series:
        return []
    buckets: dict[str, dict[str, Any]] = {}
    for key, years in series.items():
        campus = (meta.get(key) or {}).get("campus")
        if not campus:
            continue
        ref = years.get(reference_year)
        ev = years.get(evasion_year) if evasion_year is not None else ref
        if ref is None and ev is None:
            continue
        bucket = buckets.setdefault(
            campus,
            {
                "campus": campus,
                "matriculados": 0,
                "desvinculados": 0,
                **dict.fromkeys(_CAMPUS_SUMS),
                "cursos_count": 0,
                "disciplinas": [],
                "ev_matriculados": 0,
            },
        )
        if ref is not None:
            bucket["cursos_count"] += 1
            if ref.get("matriculados") is not None:
                bucket["matriculados"] += int(ref["matriculados"])
            for name in _CAMPUS_SUMS:
                bucket[name] = _sum([bucket[name], ref.get(name)])
            if ref.get("disciplinas") is not None:
                bucket["disciplinas"].append(ref["disciplinas"])
        if (
            ev is not None
            and ev.get("desvinculados") is not None
            and ev.get("matriculados")
        ):
            bucket["desvinculados"] += int(ev["desvinculados"])
            bucket["ev_matriculados"] += int(ev["matriculados"])
    results = []
    for campus_name in sorted(buckets):
        b = buckets[campus_name]
        disc = _aggregate_disciplines(b["disciplinas"])
        evasao_base = b["ev_matriculados"] or b["matriculados"]
        results.append(
            {
                "campus": campus_name,
                "matriculados": b["matriculados"],
                "desvinculados": b["desvinculados"],
                "taxa_evasao": round(b["desvinculados"] / evasao_base * 100, 2)
                if evasao_base
                else 0.0,
                "ingressantes": b["ingressantes"],
                "concluintes": b["concluintes"],
                "pcd": b["pcd"],
                "bolsas_pesquisa": b["bolsas_pesquisa"],
                "cursos_count": b["cursos_count"],
                "taxa_aprovacao": disc.get("taxa_aprovacao") if disc else None,
            }
        )
    return results


def match_diagnostics(
    courses: list[dict[str, Any]],
) -> dict[str, Any]:
    """Aponta quais cursos cadastrados no Followw casam e quais ainda não casam direto com o DPO."""
    matched = 0
    unmatched: list[dict[str, Any]] = []
    for course in courses:
        key = match_followw_course(
            name=str(course.get("name") or ""),
            shift=course.get("shift"),
            degree=course.get("degree"),
            modality=course.get("modality"),
            unit_code=course.get("unit_code"),
            unit_name=course.get("unit_name"),
        )
        if key is not None:
            matched += 1
        else:
            unmatched.append(
                {
                    "id": course.get("id"),
                    "name": course.get("name"),
                    "unit": course.get("unit_code") or course.get("unit_name") or "—",
                    "shift": course.get("shift") or "—",
                    "degree": course.get("degree") or "—",
                    "modality": course.get("modality") or "—",
                }
            )
    return {
        "total": len(courses),
        "matched": matched,
        "unmatched": len(unmatched),
        "unmatched_items": unmatched[:50],
    }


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


def _norm(text: Any) -> str:
    return _ascii_words(str(text or ""))


@lru_cache(maxsize=8192)
def _ascii_words(text: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.lower()).strip()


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


_DEGREE_LETTER = {
    "bacharelado": "B",
    "engenheiro": "B",
    "licenciatura": "L",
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
