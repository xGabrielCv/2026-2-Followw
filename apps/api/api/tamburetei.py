"""Leitura em memória (somente leitura) do snapshot local do Tamburetei UnB (PAS + DPO).

Lê `.local/data/tamburetei/snapshot.json` (fora do Git) com cache por `mtime`, sem gravar
nada no banco e sem chamadas externas durante requisições de estudantes.
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

from api import cebraspe, dpo_anuario
from api.dpo_anuario import (
    ENGENHARIAS_FCTE as _ENGENHARIAS_FCTE,
)
from api.dpo_anuario import (
    _normalize_term,
    _normalized_name,
)
from api.dpo_anuario import (
    canonical_campus as _canonical_campus,
)
from api.dpo_anuario import (
    canonical_course_name as _canonical_course_name,
)
from api.dpo_anuario import (
    canonical_degree as _canonical_degree,
)
from api.dpo_anuario import (
    canonical_shift as _canonical_shift,
)

ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_SNAPSHOT_PATH = ROOT / ".local" / "data" / "tamburetei" / "snapshot.json"
SNAPSHOT_PATH = _DEFAULT_SNAPSHOT_PATH

_CACHE_KEY: tuple[Path, int, int] | None = None
_CACHE_DATA: dict[str, Any] | None = None


def resolve_snapshot_path() -> Path:
    if SNAPSHOT_PATH != _DEFAULT_SNAPSHOT_PATH:
        return SNAPSHOT_PATH
    override = os.environ.get("TAMBURETEI_DATA_DIR", "").strip()
    if override:
        return Path(override) / "snapshot.json"
    return SNAPSHOT_PATH


def snapshot_version() -> str:
    """Identificador barato (mtime+tamanho) para invalidar caches quando DPO, Cebraspe ou Tamburetei mudam."""
    parts: list[str] = []
    any_present = False
    path = resolve_snapshot_path()
    try:
        stat = path.stat()
        parts.append(f"{path}:{stat.st_mtime_ns}:{stat.st_size}")
        any_present = True
    except OSError:
        parts.append("tamburetei:missing")
    try:
        dpo = dpo_anuario.resolve_path().stat()
        parts.append(f"dpo:{dpo.st_mtime_ns}:{dpo.st_size}")
        any_present = True
    except OSError:
        parts.append("dpo:missing")
    cb_ver = cebraspe.snapshot_version()
    if cb_ver not in ("missing", "none"):
        any_present = True
    parts.append(f"cebraspe:{cb_ver}")
    return "|".join(parts) if any_present else "missing"


class PasModality(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    sistema: str
    descricao: str


class PasQuotaScore(BaseModel):
    model_config = ConfigDict(frozen=True)

    minimo: str | None = None
    maximo: str | None = None
    observacao: str | None = None


class PasCycleEntry(BaseModel):
    model_config = ConfigDict(frozen=True)

    ciclo: str
    sistema: str
    url: str
    fonte_origem: Literal["cebraspe-oficial", "tamburetei-cache"] = "tamburetei-cache"
    observacao: str | None = None
    modalidades: list[PasModality] = []
    nome: str
    campus: str
    grau: str
    graus: list[str] = []
    turno: str
    minimo: str | None = None
    maximo: str | None = None
    pagina: int
    ingresso_conjunto: bool = False
    oferta_original: str | None = None
    cotas: dict[str, PasQuotaScore] = {}
    vagas_ofertadas: int | None = None
    selecionados: int | None = None
    vagas_nao_preenchidas: int | None = None
    inscritos_total: int | None = None
    demanda_total: float | None = None
    vagas_universal: int | None = None
    inscritos_universal: int | None = None
    demanda_universal: float | None = None


class ExamStatItem(BaseModel):
    model_config = ConfigDict(frozen=True)

    prova: str
    media: float
    desvio_padrao: float


class CutScoreEntry(BaseModel):
    model_config = ConfigDict(frozen=True)

    edicao: str
    ano: int | None = None
    processo: Literal["pas", "vestibular", "enem"] = "vestibular"
    sistema: str
    url: str
    fonte_origem: Literal["cebraspe-oficial", "tamburetei-cache"] = "cebraspe-oficial"
    observacao: str | None = None
    modalidades: list[PasModality] = []
    nome: str
    campus: str
    grau: str
    graus: list[str] = []
    turno: str
    minimo: str | None = None
    maximo: str | None = None
    pagina: int
    ingresso_conjunto: bool = False
    cotas: dict[str, PasQuotaScore] = {}
    estatisticas_prova: list[ExamStatItem] = []
    vagas_ofertadas: int | None = None
    selecionados: int | None = None
    vagas_nao_preenchidas: int | None = None


class EnemEditionInfo(BaseModel):
    model_config = ConfigDict(frozen=True)

    edicao: str
    ano: int
    url: str
    status: str
    observacao: str
    cursos: int = 0


class AdmissionWays(BaseModel):
    model_config = ConfigDict(frozen=True)

    vestibular: int = 0
    pas: int = 0
    enem: int = 0
    outras: int = 0
    total: int = 0


class DisciplineMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    matriculas: int
    aprovados: int
    reprovados: int | None = None
    trancados: int | None = None
    taxa_aprovacao: float | None = None
    taxa_reprovacao: float | None = None
    taxa_trancamento: float | None = None


class InclusionMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    ppi: int = 0
    renda: int = 0
    pcd: int = 0
    escola_publica: int = 0
    total: int = 0


class CourseYearMetrics(BaseModel):
    model_config = ConfigDict(frozen=True)

    ano: int
    vagas_totais: int | None = None
    inscritos_total: int | None = None
    ingressantes: int | None = None
    matriculados: int | None = None
    concluintes: int | None = None
    trancados: int | None = None
    desvinculados: int | None = None
    # Formados do ano por 100 ingressantes do mesmo ano (não é taxa de sucesso de turma).
    taxa_sucesso: float | None = None
    # Desligados do ano por 100 registrados no início; vazio nos anos em que o DPO não publicou.
    taxa_evasao: float | None = None
    # Edição do Anuário ainda preliminar: o 2º semestre pode estar incompleto.
    preliminar: bool = False
    # Os números do ano fecham entre si (ingresso e formados na mesma linha do curso).
    confiavel: bool = True
    # Ingresso conjunto (ABI): o aluno entra numa área básica e escolhe o curso depois. Estes campos
    # trazem a área inteira (ex.: "Engenharia" no Gama), já que o curso sozinho não tem ingressantes.
    area: str | None = None
    cursos_area: int | None = None
    ingressantes_area: int | None = None
    concluintes_area: int | None = None
    matriculados_area: int | None = None
    taxa_sucesso_area: float | None = None
    ingresso_vias: AdmissionWays | None = None
    ingresso_vias_area: AdmissionWays | None = None
    disciplinas: DisciplineMetrics | None = None
    inclusao: InclusionMetrics | None = None
    pcd: int | None = None
    bolsas_pesquisa: int | None = None


class CourseIndicatorSummary(BaseModel):
    model_config = ConfigDict(frozen=True)

    pas_latest: float | None = None
    pas_average: float | None = None
    pas_cycle: str | None = None
    pas_cycles_count: int = 0
    vestibular_latest: float | None = None
    vestibular_average: float | None = None
    vestibular_edition: str | None = None
    vestibular_editions_count: int = 0
    demanda_pas: float | None = None
    vagas_pas: int | None = None
    # corte mínimo do ciclo mais recente por cota (id da cota -> nota); só valores numéricos
    pas_cotas_latest: dict[str, float] = {}
    # de qual ciclo é o corte de cada cota: numa cota sem selecionados recentes, é um mais antigo
    pas_cotas_cycle: dict[str, str] = {}
    vagas_nao_preenchidas_pas: int | None = None
    latest_metrics: CourseYearMetrics | None = None


class CourseIndicatorsDetail(BaseModel):
    model_config = ConfigDict(frozen=True)

    course_id: int
    pas_latest: float | None = None
    pas_average: float | None = None
    pas_cycle: str | None = None
    pas_history: list[PasCycleEntry] = []
    vestibular_latest: float | None = None
    vestibular_average: float | None = None
    vestibular_edition: str | None = None
    vestibular_history: list[CutScoreEntry] = []
    enem_editions: list[EnemEditionInfo] = []
    latest_metrics: CourseYearMetrics | None = None
    historical_metrics: list[CourseYearMetrics] = []
    vagas_zeradas_pas: list[dict[str, Any]] = []
    tamburetei_slug: str | None = None
    updated_at: str | None = None


class CampusDashboardSummary(BaseModel):
    model_config = ConfigDict(frozen=True)

    campus: str
    matriculados: int
    desvinculados: int
    taxa_evasao: float
    taxa_media_anual: float | None = None
    ingressantes: int | None = None
    concluintes: int | None = None
    pcd: int | None = None
    bolsas_pesquisa: int | None = None
    cursos_count: int | None = None
    taxa_aprovacao: float | None = None


class UnbYearFlow(BaseModel):
    model_config = ConfigDict(frozen=True)

    ano: int
    # `None` = a edição do Anuário daquele ano não publicou o número.
    ingressantes: int | None = None
    matriculados: int | None = None
    concluintes: int | None = None
    trancados: int | None = None
    evadidos: int | None = None
    taxa_formacao: float | None = None
    taxa_evasao: float | None = None
    preliminar: bool = False
    ingresso_vias: AdmissionWays | None = None
    disciplinas: DisciplineMetrics | None = None
    inclusao: InclusionMetrics | None = None
    pcd: int | None = None
    bolsas_pesquisa: int | None = None


class UnbDashboardSummary(BaseModel):
    model_config = ConfigDict(frozen=True)

    total_cursos: int
    total_campi: int
    ingressantes: int
    matriculados: int
    concluintes: int
    trancados: int
    evadidos: int
    taxa_media_formacao: float | None = None
    taxa_media_evasao: float | None = None
    resumo_campi: list[CampusDashboardSummary] = []
    fluxo_estudantes: list[UnbYearFlow] = []
    updated_at: str | None = None
    # Ano mais novo disponível no Anuário (inclusive preliminar/preview).
    ano_referencia: int | None = None
    preliminar: bool = False
    ano_evasao: int | None = None
    ingresso_vias: AdmissionWays | None = None
    disciplinas: DisciplineMetrics | None = None
    inclusao: InclusionMetrics | None = None
    pcd: int | None = None
    bolsas_pesquisa: int | None = None
    fonte: Literal["anuario-dpo", "tamburetei"] = "tamburetei"


class CourseIndicatorsCatalog(BaseModel):
    model_config = ConfigDict(frozen=True)

    updated_at: str | None = None
    dashboard: UnbDashboardSummary | None = None
    courses: dict[str, CourseIndicatorSummary] = {}


class ExternalOutcomeRates(BaseModel):
    """Taxas históricas públicas vindas do Tamburetei/DPO (fora dos compartilhamentos do Followw)."""

    model_config = ConfigDict(frozen=True)

    classrooms: int
    approved: float
    failed: float
    dropped: float
    enrolled: int
    source: Literal["tamburetei"] = "tamburetei"
    semesters: list[str] = []


class ExternalSubjectRate(BaseModel):
    model_config = ConfigDict(frozen=True)

    code: str
    name: str
    rates: ExternalOutcomeRates


def _load_snapshot() -> dict[str, Any]:
    global _CACHE_KEY, _CACHE_DATA
    path = resolve_snapshot_path()
    try:
        stat = path.stat()
    except OSError:
        return {}
    key = (path, stat.st_mtime_ns, stat.st_size)
    if _CACHE_KEY == key and _CACHE_DATA is not None:
        return _CACHE_DATA
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {}
    except OSError, ValueError:
        return {}
    _CACHE_KEY = key
    _CACHE_DATA = data
    return data


def _parse_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        parsed = float(str(value).replace(",", "."))
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def _bounded_percent(value: Any) -> float | None:
    parsed = _parse_float(value)
    if parsed is None or not (0.0 <= parsed <= 100.0):
        return None
    return parsed


def _parse_year_metrics(raw: Any) -> CourseYearMetrics | None:
    if not isinstance(raw, dict) or raw.get("ano") is None:
        return None
    try:
        return CourseYearMetrics(
            ano=int(raw["ano"]),
            vagas_totais=raw.get("vagas_totais"),
            inscritos_total=raw.get("inscritos_total"),
            ingressantes=raw.get("ingressantes"),
            matriculados=raw.get("matriculados"),
            concluintes=raw.get("concluintes"),
            trancados=raw.get("trancados"),
            desvinculados=raw.get("desvinculados"),
            taxa_sucesso=_bounded_percent(raw.get("taxa_sucesso")),
            taxa_evasao=_bounded_percent(raw.get("taxa_evasao")),
        )
    except TypeError, ValueError:
        return None


def _match_pas_record(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
    source: dict[str, Any],
) -> dict[str, Any] | None:
    if modality and _normalize_term(modality) in {"a distancia", "ead"}:
        return None
    campus = _canonical_campus(f"{unit_code or ''} {unit_name or ''}")
    canon_name = _canonical_course_name(name)
    canon_shift = _canonical_shift(shift)
    canon_degree = _canonical_degree(canon_name, degree)

    matches = []
    for item in source.get("registros") or []:
        if not isinstance(item, dict):
            continue
        if _canonical_campus(item.get("campus")) != campus:
            continue
        if canon_shift and _canonical_shift(item.get("turno")) != canon_shift:
            continue
        graus = [str(g) for g in (item.get("graus") or [])]
        if canon_degree and not any(_normalize_term(g) == canon_degree for g in graus):
            continue
        item_name = _canonical_course_name(str(item.get("nome") or ""))
        if item_name == canon_name or (
            bool(item.get("ingressoConjunto")) and canon_name in _ENGENHARIAS_FCTE
        ):
            matches.append(item)

    if len(matches) == 1:
        return matches[0]
    # Quando a matriz do curso ainda não foi informada (ex.: card na busca), se há apenas 1
    # registro com mesmo campus+nome+turno ignorando grau, ou todos têm o mesmo mínimo:
    if not matches and canon_degree:
        return None
    return None


def _match_dpo_course(
    *,
    name: str,
    shift: str | None,
    degree: str | None,
    modality: str | None,
    unit_code: str | None,
    unit_name: str | None,
    courses: list[dict[str, Any]],
) -> dict[str, Any] | None:
    if modality and _normalize_term(modality) in {"a distancia", "ead"}:
        return None
    campus = _canonical_campus(f"{unit_code or ''} {unit_name or ''}")
    canon_name = _canonical_course_name(name)
    raw_norm = _normalized_name(name)
    canon_shift = _canonical_shift(shift)
    canon_degree = _canonical_degree(canon_name, degree)

    def _matches(require_degree: bool) -> list[dict[str, Any]]:
        found = []
        for item in courses:
            if not isinstance(item, dict):
                continue
            item_mod = _normalize_term(str(item.get("modalidade") or ""))
            if item_mod in {"a distancia", "ead"}:
                continue
            if _canonical_campus(item.get("campus")) != campus:
                continue
            if canon_shift and _canonical_shift(item.get("turno")) != canon_shift:
                continue
            item_raw = _normalized_name(str(item.get("nome") or ""))
            item_canon = _canonical_course_name(str(item.get("nome") or ""))
            if item_raw != raw_norm and item_canon != canon_name:
                continue
            if require_degree and canon_degree:
                item_deg = _canonical_degree(item_canon, item.get("grau"))
                if item_deg != canon_degree:
                    continue
            found.append(item)
        return found

    exact = _matches(require_degree=True)
    if len(exact) == 1:
        return exact[0]
    if not exact and canon_degree:
        relaxed = _matches(require_degree=False)
        if len(relaxed) == 1:
            return relaxed[0]
    # Se empatou apenas entre bacharelado/licenciatura e já há 1 com métricas, só devolve se único.
    with_metrics = [item for item in exact if item.get("metricas_recentes")]
    if len(with_metrics) == 1:
        return with_metrics[0]
    return None


def _compute_pas_stats(
    history: list[PasCycleEntry],
) -> tuple[float | None, float | None, str | None]:
    latest_score: float | None = None
    latest_cycle: str | None = None
    numeric_scores: list[float] = []
    for entry in history:
        score = _parse_float(entry.minimo)
        if score is None:
            continue
        if latest_score is None:
            latest_score = round(score, 3)
            latest_cycle = entry.ciclo
        numeric_scores.append(score)
    average = (
        round(sum(numeric_scores) / len(numeric_scores), 3) if numeric_scores else None
    )
    return latest_score, average, latest_cycle


def _latest_quota_cutoffs(
    history: list[PasCycleEntry],
) -> dict[str, tuple[float, str]]:
    """Para cada cota, o corte mínimo e o ciclo mais recente em que ela tem valor numérico."""
    out: dict[str, tuple[float, str]] = {}
    for entry in history:  # já ordenado do ciclo mais novo para o mais antigo
        universal = _parse_float(entry.minimo)
        if universal is not None:
            out.setdefault("universal", (round(universal, 3), entry.ciclo))
        for quota_id, score in entry.cotas.items():
            value = _parse_float(score.minimo)
            if value is not None:
                out.setdefault(quota_id, (round(value, 3), entry.ciclo))
    return out


_BRIDGE_CACHE: tuple[str, dict[str, str]] | None = None


def _bridge(snapshot: dict[str, Any]) -> dict[str, str]:
    global _BRIDGE_CACHE
    version = snapshot_version()
    if _BRIDGE_CACHE is not None and _BRIDGE_CACHE[0] == version:
        return _BRIDGE_CACHE[1]
    value = dpo_anuario.bridge(snapshot.get("courses") or [])
    _BRIDGE_CACHE = (version, value)
    return value


def _anuario_series(
    matched: dict[str, Any] | None, snapshot: dict[str, Any]
) -> list[CourseYearMetrics]:
    """Séries lidas direto do Anuário do DPO para o curso casado no catálogo, da mais nova."""
    if not matched or not matched.get("slug") or not dpo_anuario.available():
        return []
    key = _bridge(snapshot).get(str(matched["slug"]))
    if key is None:
        return []
    series = dpo_anuario.series_by_key().get(key) or {}
    return [
        CourseYearMetrics(ano=year, **numbers)
        for year, numbers in sorted(series.items(), reverse=True)
    ]


def _direct_dpo_series(
    *,
    name: str,
    shift: str | None,
    unit_code: str | None,
    unit_name: str | None,
    degree: str | None,
    modality: str | None,
    include_preliminary: bool = True,
) -> tuple[str | None, list[CourseYearMetrics]]:
    """Casamento direto entre catálogo do Followw e séries do Anuário DPO, sem depender do Tamburetei."""
    if not dpo_anuario.available():
        return None, []
    key, items = dpo_anuario.series_for_followw_course(
        name=name,
        shift=shift,
        unit_code=unit_code,
        unit_name=unit_name,
        degree=degree,
        modality=modality,
        include_preliminary=include_preliminary,
    )
    if not items:
        return None, []
    return key, [CourseYearMetrics(ano=year, **numbers) for year, numbers in items]


def _build_pas_entry(
    source: dict[str, Any],
    record: dict[str, Any],
    *,
    course_name: str,
    fonte_origem: Literal["cebraspe-oficial", "tamburetei-cache"],
) -> PasCycleEntry:
    modalidades = [
        PasModality(
            id=str(m["id"]),
            sistema=str(m["sistema"]),
            descricao=str(m["descricao"]),
        )
        for m in (source.get("modalidades") or [])
        if isinstance(m, dict) and m.get("id")
    ]
    cotas: dict[str, PasQuotaScore] = {}
    for key, score in (record.get("cotas") or {}).items():
        if isinstance(score, dict):
            cotas[str(key)] = PasQuotaScore(
                minimo=score.get("minimo"),
                maximo=score.get("maximo"),
                observacao=score.get("observacao"),
            )
    return PasCycleEntry(
        ciclo=str(source.get("ciclo") or ""),
        sistema=str(source.get("sistema") or "Sistema Universal"),
        url=str(source.get("url") or ""),
        fonte_origem=fonte_origem,
        observacao=source.get("observacao"),
        modalidades=modalidades,
        nome=str(record.get("nome") or course_name),
        campus=str(record.get("campus") or ""),
        grau=str(record.get("grau") or ""),
        graus=[str(g) for g in (record.get("graus") or [])],
        turno=str(record.get("turno") or ""),
        minimo=record.get("minimo"),
        maximo=record.get("maximo"),
        pagina=int(record.get("pagina") or 1),
        ingresso_conjunto=bool(record.get("ingressoConjunto")),
        oferta_original=record.get("ofertaOriginal"),
        cotas=cotas,
        vagas_ofertadas=record.get("vagas_ofertadas"),
        selecionados=record.get("selecionados"),
        vagas_nao_preenchidas=record.get("vagas_nao_preenchidas"),
        inscritos_total=record.get("inscritos_total"),
        demanda_total=record.get("demanda_total"),
        vagas_universal=record.get("vagas_universal"),
        inscritos_universal=record.get("inscritos_universal"),
        demanda_universal=record.get("demanda_universal"),
    )


def course_indicators(
    *,
    course_id: int,
    name: str,
    shift: str | None,
    unit_code: str | None,
    unit_name: str | None,
    degree: str | None = None,
    modality: str | None = None,
    include_preliminary: bool = True,
) -> CourseIndicatorsDetail:
    snapshot = _load_snapshot()
    # 1º prioriza boletins oficiais direto do Cebraspe por ciclo;
    # 2º preserva cache histórico do Tamburetei apenas para ciclos ausentes.
    pas_by_cycle: dict[str, PasCycleEntry] = {}
    for source, record in cebraspe.pas_cycles_for_course(
        name=name,
        shift=shift,
        degree=degree,
        modality=modality,
        unit_code=unit_code,
        unit_name=unit_name,
    ):
        entry = _build_pas_entry(
            source, record, course_name=name, fonte_origem="cebraspe-oficial"
        )
        if entry.ciclo:
            pas_by_cycle[entry.ciclo] = entry

    for source in snapshot.get("pas_cycles") or []:
        if not isinstance(source, dict):
            continue
        ciclo = str(source.get("ciclo") or "")
        if not ciclo or ciclo in pas_by_cycle:
            continue
        record = _match_pas_record(
            name=name,
            shift=shift,
            degree=degree,
            modality=modality,
            unit_code=unit_code,
            unit_name=unit_name,
            source=source,
        )
        if record is None:
            continue
        pas_by_cycle[ciclo] = _build_pas_entry(
            source, record, course_name=name, fonte_origem="tamburetei-cache"
        )

    pas_history = sorted(pas_by_cycle.values(), key=lambda e: e.ciclo, reverse=True)
    pas_latest, pas_average, pas_cycle = _compute_pas_stats(pas_history)

    vestibular_history: list[CutScoreEntry] = []
    for source, record in cebraspe.vestibular_for_course(
        name=name,
        shift=shift,
        degree=degree,
        modality=modality,
        unit_code=unit_code,
        unit_name=unit_name,
    ):
        modalidades = [
            PasModality(
                id=str(m["id"]),
                sistema=str(m["sistema"]),
                descricao=str(m["descricao"]),
            )
            for m in (source.get("modalidades") or [])
            if isinstance(m, dict) and m.get("id")
        ]
        cotas = {
            str(key): PasQuotaScore(
                minimo=score.get("minimo"),
                maximo=score.get("maximo"),
                observacao=score.get("observacao"),
            )
            for key, score in (record.get("cotas") or {}).items()
            if isinstance(score, dict)
        }
        stats_prova = [
            ExamStatItem(
                prova=str(st.get("prova") or ""),
                media=float(st.get("media") or 0),
                desvio_padrao=float(st.get("desvio_padrao") or 0),
            )
            for st in (source.get("estatisticas_prova") or [])
            if isinstance(st, dict) and st.get("prova")
        ]
        vestibular_history.append(
            CutScoreEntry(
                edicao=str(source.get("edicao") or ""),
                ano=int(source.get("ano")) if source.get("ano") else None,
                processo="vestibular",
                sistema=str(source.get("sistema") or "Sistema Universal"),
                url=str(source.get("url") or ""),
                fonte_origem="cebraspe-oficial",
                observacao=source.get("observacao"),
                modalidades=modalidades,
                nome=str(record.get("nome") or name),
                campus=str(record.get("campus") or ""),
                grau=str(record.get("grau") or ""),
                graus=[str(g) for g in (record.get("graus") or [])],
                turno=str(record.get("turno") or ""),
                minimo=record.get("minimo"),
                maximo=record.get("maximo"),
                pagina=int(record.get("pagina") or 1),
                ingresso_conjunto=bool(record.get("ingressoConjunto")),
                cotas=cotas,
                estatisticas_prova=stats_prova,
                vagas_ofertadas=record.get("vagas_ofertadas"),
                selecionados=record.get("selecionados"),
                vagas_nao_preenchidas=record.get("vagas_nao_preenchidas"),
            )
        )

    vest_values = [
        (entry.edicao, val)
        for entry in vestibular_history
        if (val := _parse_float(entry.minimo)) is not None
    ]
    vestibular_latest = vest_values[0][1] if vest_values else None
    vestibular_edition = vest_values[0][0] if vest_values else None
    vestibular_average = (
        round(sum(v for _, v in vest_values) / len(vest_values), 2)
        if vest_values
        else None
    )
    enem_editions = [EnemEditionInfo(**item) for item in cebraspe.enem_status_list()]
    zero_vac_notices = cebraspe.zero_vacancy_cycles_for_course(
        name=name,
        shift=shift,
        degree=degree,
        modality=modality,
        unit_code=unit_code,
        unit_name=unit_name,
    )
    # 1º tenta ligação direta DPO ↔ Followw (independe do Tamburetei);
    # 2º só recorre ao Tamburetei como fallback para cursos fora do casamento direto.
    direct_key, anuario = _direct_dpo_series(
        name=name,
        shift=shift,
        unit_code=unit_code,
        unit_name=unit_name,
        degree=degree,
        modality=modality,
        include_preliminary=include_preliminary,
    )
    matched_dpo = (
        None
        if anuario
        else _match_dpo_course(
            name=name,
            shift=shift,
            degree=degree,
            modality=modality,
            unit_code=unit_code,
            unit_name=unit_name,
            courses=snapshot.get("courses") or [],
        )
    )
    if anuario:
        historical_metrics = anuario
        latest_metrics = anuario[0]
    else:
        fallback_anuario = [
            item
            for item in _anuario_series(matched_dpo, snapshot)
            if include_preliminary or not item.preliminar
        ]
        if fallback_anuario:
            historical_metrics = fallback_anuario
            latest_metrics = fallback_anuario[0]
        else:
            historical_metrics = (
                sorted(
                    (
                        parsed
                        for raw in (
                            matched_dpo.get("metricas_historicas") or []
                            if matched_dpo
                            else []
                        )
                        if (parsed := _parse_year_metrics(raw)) is not None
                    ),
                    key=lambda item: item.ano,
                    reverse=True,
                )
                if matched_dpo
                else []
            )
            latest_metrics = (
                _parse_year_metrics(matched_dpo.get("metricas_recentes"))
                if matched_dpo
                else None
            )

    return CourseIndicatorsDetail(
        course_id=course_id,
        pas_latest=pas_latest,
        pas_average=pas_average,
        pas_cycle=pas_cycle,
        pas_history=pas_history,
        vestibular_latest=vestibular_latest,
        vestibular_average=vestibular_average,
        vestibular_edition=vestibular_edition,
        vestibular_history=vestibular_history,
        enem_editions=enem_editions,
        latest_metrics=latest_metrics,
        historical_metrics=historical_metrics,
        vagas_zeradas_pas=zero_vac_notices,
        tamburetei_slug=direct_key
        or (
            str(matched_dpo["slug"])
            if matched_dpo and matched_dpo.get("slug")
            else None
        ),
        updated_at=cebraspe.load_catalog().get("updated_at")
        or dpo_anuario.updated_at()
        or snapshot.get("updated_at"),
    )


def course_indicator_summary(
    *,
    course_id: int,
    name: str,
    shift: str | None,
    unit_code: str | None,
    unit_name: str | None,
    degree: str | None = None,
    modality: str | None = None,
    include_preliminary: bool = True,
) -> CourseIndicatorSummary:
    detail = course_indicators(
        course_id=course_id,
        name=name,
        shift=shift,
        unit_code=unit_code,
        unit_name=unit_name,
        degree=degree,
        modality=modality,
        include_preliminary=include_preliminary,
    )
    cutoffs = _latest_quota_cutoffs(detail.pas_history)
    return CourseIndicatorSummary(
        pas_latest=detail.pas_latest,
        pas_average=detail.pas_average,
        pas_cycle=detail.pas_cycle,
        pas_cycles_count=sum(
            1 for entry in detail.pas_history if _parse_float(entry.minimo) is not None
        ),
        vestibular_latest=detail.vestibular_latest,
        vestibular_average=detail.vestibular_average,
        vestibular_edition=detail.vestibular_edition,
        vestibular_editions_count=sum(
            1
            for entry in detail.vestibular_history
            if _parse_float(entry.minimo) is not None
        ),
        demanda_pas=next(
            (
                e.demanda_total
                for e in detail.pas_history
                if e.demanda_total is not None
            ),
            None,
        ),
        vagas_pas=next(
            (
                e.vagas_ofertadas
                for e in detail.pas_history
                if e.vagas_ofertadas is not None
            ),
            None,
        ),
        pas_cotas_latest={key: value for key, (value, _) in cutoffs.items()},
        pas_cotas_cycle={key: cycle for key, (_, cycle) in cutoffs.items()},
        vagas_nao_preenchidas_pas=next(
            (
                e.vagas_nao_preenchidas
                for e in detail.pas_history
                if e.vagas_nao_preenchidas is not None
            ),
            None,
        ),
        latest_metrics=detail.latest_metrics,
    )


def _anuario_dashboard(
    snapshot: dict[str, Any],
    *,
    include_preliminary: bool = True,
    followw_courses_count: int | None = None,
) -> UnbDashboardSummary | None:
    flow = dpo_anuario.national_flow(include_preliminary=include_preliminary)
    with_enrolled = [item for item in flow if item["matriculados"] is not None]
    if not with_enrolled:
        return None
    reference = with_enrolled[-1]
    closed = [item for item in with_enrolled if not item["preliminar"]]
    evasion_ref = (
        reference
        if reference["evasao_publicada"]
        else next((item for item in reversed(closed) if item["evasao_publicada"]), None)
    )
    # Resumo por campus diretamente das unidades do Anuário DPO (sem depender do Tamburetei).
    radar = dpo_anuario.campus_radar(
        reference_year=reference["ano"],
        evasion_year=evasion_ref["ano"] if evasion_ref else None,
    )
    resumo_campi = [CampusDashboardSummary(**item) for item in radar]
    total_cursos = (
        sum(item.cursos_count or 0 for item in resumo_campi)
        or followw_courses_count
        or len(snapshot.get("courses") or [])
    )
    return UnbDashboardSummary(
        total_cursos=total_cursos,
        total_campi=len(resumo_campi),
        ingressantes=reference["ingressantes"],
        matriculados=reference["matriculados"],
        concluintes=reference["concluintes"],
        trancados=reference["trancados"],
        evadidos=evasion_ref["evadidos"] if evasion_ref else 0,
        taxa_media_formacao=reference["taxa_formacao"],
        taxa_media_evasao=evasion_ref["taxa_evasao"] if evasion_ref else None,
        resumo_campi=resumo_campi,
        fluxo_estudantes=[
            UnbYearFlow(
                ano=item["ano"],
                ingressantes=item["ingressantes"],
                matriculados=item["matriculados"],
                concluintes=item["concluintes"],
                trancados=item["trancados"],
                evadidos=item["evadidos"],
                taxa_formacao=item["taxa_formacao"],
                taxa_evasao=item["taxa_evasao"],
                preliminar=item["preliminar"],
                ingresso_vias=item.get("ingresso_vias"),
                disciplinas=item.get("disciplinas"),
                inclusao=item.get("inclusao"),
                pcd=item.get("pcd"),
                bolsas_pesquisa=item.get("bolsas_pesquisa"),
            )
            for item in flow
        ],
        updated_at=dpo_anuario.updated_at(),
        ano_referencia=reference["ano"],
        preliminar=bool(reference["preliminar"]),
        ano_evasao=evasion_ref["ano"] if evasion_ref else None,
        ingresso_vias=reference.get("ingresso_vias"),
        disciplinas=reference.get("disciplinas"),
        inclusao=reference.get("inclusao"),
        pcd=reference.get("pcd"),
        bolsas_pesquisa=reference.get("bolsas_pesquisa"),
        fonte="anuario-dpo",
    )


def dashboard_summary(
    *,
    include_preliminary: bool = True,
    followw_courses_count: int | None = None,
) -> UnbDashboardSummary | None:
    snapshot = _load_snapshot()
    if (
        dpo_anuario.available()
        and (
            direct := _anuario_dashboard(
                snapshot,
                include_preliminary=include_preliminary,
                followw_courses_count=followw_courses_count,
            )
        )
        is not None
    ):
        return direct
    raw = snapshot.get("dashboard")
    if not isinstance(raw, dict) or not raw.get("total_cursos"):
        return None
    campuses: list[CampusDashboardSummary] = []
    for item in raw.get("resumo_campi") or []:
        if not isinstance(item, dict) or not item.get("campus"):
            continue
        campuses.append(
            CampusDashboardSummary(
                campus=str(item["campus"]),
                matriculados=int(item.get("matriculados") or 0),
                desvinculados=int(item.get("desvinculados") or 0),
                taxa_evasao=round(float(item.get("taxa_evasao") or 0.0), 2),
                taxa_media_anual=_parse_float(item.get("taxa_media_anual")),
            )
        )
    flow_years: list[UnbYearFlow] = []
    for item in raw.get("fluxo_estudantes") or []:
        if not isinstance(item, dict) or item.get("ano") is None:
            continue
        flow_years.append(
            UnbYearFlow(
                ano=int(item["ano"]),
                ingressantes=int(item.get("ingressantes") or 0),
                matriculados=int(item.get("matriculados") or 0),
                concluintes=int(item.get("concluintes") or 0),
                trancados=int(item.get("trancados") or 0),
                evadidos=int(item.get("evadidos") or 0),
                taxa_formacao=_parse_float(item.get("taxa_formacao")),
                taxa_evasao=_parse_float(item.get("taxa_evasao")),
            )
        )
    flow_years.sort(key=lambda item: item.ano)
    return UnbDashboardSummary(
        total_cursos=int(raw.get("total_cursos") or 0),
        total_campi=int(raw.get("total_campi") or 0),
        ingressantes=int(raw.get("ingressantes") or 0),
        matriculados=int(raw.get("matriculados") or 0),
        concluintes=int(raw.get("concluintes") or 0),
        trancados=int(raw.get("trancados") or 0),
        evadidos=int(raw.get("evadidos") or 0),
        taxa_media_formacao=_parse_float(raw.get("taxa_media_formacao")),
        taxa_media_evasao=_parse_float(raw.get("taxa_media_evasao")),
        resumo_campi=campuses,
        fluxo_estudantes=flow_years,
        updated_at=snapshot.get("updated_at"),
    )


def _subject_external_rates(raw: dict[str, Any]) -> ExternalOutcomeRates | None:
    consolidada = raw.get("metrica_consolidada")
    if not isinstance(consolidada, dict):
        return None
    enrolled = int(consolidada.get("matriculados") or 0)
    # Respeita a supressão LGPD do próprio Tamburetei/DPO (n < 5 ou taxa suprimida).
    if enrolled < 5 or consolidada.get("taxa_aprovacao_acumulada") is None:
        return None
    approved_n = int(consolidada.get("aprovados") or 0)
    failed_n = int(consolidada.get("reprovados_nota") or 0) + int(
        consolidada.get("reprovados_falta") or 0
    )
    dropped_n = int(consolidada.get("trancamentos") or 0)
    metricas = [
        m
        for m in (raw.get("metricas") or [])
        if isinstance(m, dict) and not m.get("amostragem_suprimida_lgpd")
    ]
    semesters = sorted(
        {
            f"{m['ano']}.{m['semestre']}"
            for m in metricas
            if m.get("ano") and m.get("semestre")
        },
        reverse=True,
    )
    return ExternalOutcomeRates(
        classrooms=0,
        approved=round((approved_n / enrolled) * 100.0, 1),
        failed=round((failed_n / enrolled) * 100.0, 1),
        dropped=round((dropped_n / enrolled) * 100.0, 1),
        enrolled=enrolled,
        semesters=semesters,
    )


def subject_external_outcomes(code: str) -> ExternalOutcomeRates | None:
    snapshot = _load_snapshot()
    target = code.strip().upper()
    for item in snapshot.get("subjects") or []:
        if not isinstance(item, dict):
            continue
        if str(item.get("codigo") or "").strip().upper() == target:
            return _subject_external_rates(item)
    return None


def all_external_subject_rates(
    allowed_codes: set[str] | None = None,
) -> list[ExternalSubjectRate]:
    snapshot = _load_snapshot()
    results: list[ExternalSubjectRate] = []
    for item in snapshot.get("subjects") or []:
        if not isinstance(item, dict):
            continue
        code = str(item.get("codigo") or "").strip().upper()
        if not code:
            continue
        if allowed_codes is not None and code not in allowed_codes:
            continue
        rates = _subject_external_rates(item)
        if rates is None:
            continue
        results.append(
            ExternalSubjectRate(
                code=code,
                name=str(item.get("nome") or code),
                rates=rates,
            )
        )
    results.sort(key=lambda entry: (-entry.rates.failed, entry.code))
    return results


def snapshot_updated_at() -> str | None:
    return _load_snapshot().get("updated_at")
