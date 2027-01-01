"""O que cada fonte de dados públicos tem agora: anos, contagens e arquivos, para o painel.

Só números agregados e nomes de arquivos de dados públicos; nada de caminho completo nem conteúdo.
"""

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api import cebraspe, dpo_anuario, tamburetei
from api.db.models import (
    Classroom,
    Course,
    Curriculum,
    CurriculumEquivalence,
    Professor,
    RestaurantMenu,
    Subject,
)
from api.modules.sync import schedule, sources


class Fact(BaseModel):
    label: str
    value: str


class Table(BaseModel):
    title: str
    columns: list[str]
    rows: list[list[str]]


class SourceDetails(BaseModel):
    facts: list[Fact] = []
    tables: list[Table] = []
    note: str | None = None


def _n(value: int | None) -> str:
    return "—" if value is None else f"{value:,}".replace(",", ".")


def _when(value: Any) -> str:
    if not value:
        return "—"
    try:
        moment = (
            value if isinstance(value, datetime) else datetime.fromisoformat(str(value))
        )
    except ValueError:
        return "—"
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(schedule.BRASILIA).strftime("%d/%m/%Y, %H:%M")


def _file_row(path: Path) -> list[str]:
    stat = path.stat()
    return [
        path.name,
        f"{stat.st_size / 1024:,.0f} KB".replace(",", "."),
        _when(datetime.fromtimestamp(stat.st_mtime, UTC)),
    ]


def _old_curricula_read() -> str:
    try:
        return _when(datetime.fromisoformat(sources.OLD_CURRICULA_MARKER.read_text()))
    except OSError, ValueError:
        return "ainda não"


async def _catalog(session: AsyncSession) -> SourceDetails:
    count = lambda model: session.scalar(select(func.count()).select_from(model))
    semesters = (
        await session.execute(
            select(Classroom.semester, func.count())
            .group_by(Classroom.semester)
            .order_by(Classroom.semester.desc())
            .limit(8)
        )
    ).all()
    files = [_file_row(path) for path in sources.catalog_files()]
    inactive = await session.scalar(
        select(func.count()).select_from(Curriculum).where(Curriculum.active.is_(False))
    )
    return SourceDetails(
        facts=[
            Fact(label="Cursos", value=_n(await count(Course))),
            Fact(label="Currículos", value=_n(await count(Curriculum))),
            Fact(label="Currículos inativos", value=_n(inactive)),
            Fact(label="Inativos relidos em", value=_old_curricula_read()),
            Fact(label="Disciplinas", value=_n(await count(Subject))),
            Fact(label="Docentes", value=_n(await count(Professor))),
            Fact(label="Turmas guardadas", value=_n(await count(Classroom))),
        ],
        tables=[
            Table(
                title="Turmas por semestre",
                columns=["Semestre", "Turmas"],
                rows=[[semester, _n(total)] for semester, total in semesters],
            ),
            Table(
                title="Arquivos do catálogo (CSV lidos pelo banco)",
                columns=["Arquivo", "Tamanho", "Atualizado"],
                rows=files,
            ),
        ],
    )


async def _equivalences(session: AsyncSession) -> SourceDetails:
    count = lambda query: session.scalar(query)
    general = await count(
        select(func.count())
        .select_from(Subject)
        .where(Subject.equivalences.is_not(None))
    )
    rules, subjects, matrices = (
        await session.execute(
            select(
                func.count(),
                func.count(func.distinct(CurriculumEquivalence.subject_code)),
                func.count(func.distinct(CurriculumEquivalence.curriculum_id)),
            )
        )
    ).one()
    by_course = (
        await session.execute(
            select(Course.name, func.count())
            .select_from(CurriculumEquivalence)
            .join(Curriculum, Curriculum.id == CurriculumEquivalence.curriculum_id)
            .join(Course, Course.id == Curriculum.course_id)
            .group_by(Course.id, Course.name)
            .order_by(func.count().desc(), Course.name)
            .limit(10)
        )
    ).all()
    return SourceDetails(
        facts=[
            Fact(label="Disciplinas com equivalência geral", value=_n(general)),
            Fact(label="Regras que valem só num currículo", value=_n(rules)),
            Fact(label="Disciplinas com regra por currículo", value=_n(subjects)),
            Fact(label="Matrizes curriculares com regra própria", value=_n(matrices)),
        ],
        tables=[
            Table(
                title="Cursos com mais regras próprias",
                columns=["Curso", "Regras"],
                rows=[[name, _n(total)] for name, total in by_course],
            )
        ],
        note=(
            "Lido da página pública de cada disciplina no SIGAA, sem login: o campo "
            "\u201cEquivalências\u201d (vale para todos) e a tabela "
            "\u201cEquivalência(s) Específica(s)\u201d (vale só na matriz indicada; regras com "
            "vigência encerrada ficam de fora)."
        ),
    )


async def _restaurant(session: AsyncSession) -> SourceDetails:
    rows = (
        await session.execute(
            select(
                RestaurantMenu.campus,
                func.count(),
                func.min(RestaurantMenu.date),
                func.max(RestaurantMenu.date),
                func.max(RestaurantMenu.synced_at),
            ).group_by(RestaurantMenu.campus)
        )
    ).all()
    return SourceDetails(
        tables=[
            Table(
                title="Cardápios guardados por campus",
                columns=["Campus", "Dias", "De", "Até", "Última leitura"],
                rows=[
                    [campus, _n(days), str(first), str(last), _when(synced)]
                    for campus, days, first, last, synced in rows
                ],
            )
        ]
    )


def _tamburetei() -> SourceDetails:
    meta_path = sources.TAMBURETEI_META
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except OSError, ValueError:
        meta = {}
    snapshot = tamburetei._load_snapshot()
    years = sorted(
        {
            int(item["ano"])
            for course in snapshot.get("courses") or []
            if isinstance(course, dict)
            for item in course.get("metricas_historicas") or []
            if isinstance(item, dict) and str(item.get("ano", "")).isdigit()
        }
    )
    cycles = [
        str(cycle.get("ciclo"))
        for cycle in snapshot.get("pas_cycles") or []
        if isinstance(cycle, dict) and cycle.get("ciclo")
    ]
    subjects = [s for s in snapshot.get("subjects") or [] if isinstance(s, dict)]
    with_rates = sum(1 for s in subjects if tamburetei._subject_external_rates(s))
    return SourceDetails(
        facts=[
            Fact(label="Última conferência", value=_when(meta.get("checked_at"))),
            Fact(label="Última mudança real", value=_when(meta.get("updated_at"))),
            Fact(label="Cursos no catálogo", value=_n(meta.get("courses"))),
            Fact(label="Matérias", value=_n(len(subjects))),
            Fact(
                label="Matérias com taxa de aprovação publicada", value=_n(with_rates)
            ),
            Fact(label="Ciclos do PAS", value=", ".join(cycles) or "—"),
            Fact(
                label="Anos dos indicadores do curso (reserva para curso fora do Anuário)",
                value=f"{years[0]} a {years[-1]}" if years else "—",
            ),
            Fact(
                label="Formato", value="JSON local, lido uma vez e guardado em memória"
            ),
        ],
        note=(
            "Do Tamburetei vêm as notas do PAS, o catálogo de cursos e as taxas de aprovação por "
            "matéria. Os números por curso vêm só do Anuário do DPO; os do Tamburetei aparecem apenas "
            "para curso que o Anuário não tem, nunca misturados na mesma série."
        ),
    )


async def _course_dicts(session: AsyncSession) -> list[dict[str, Any]]:
    courses = list(await session.scalars(select(Course).order_by(Course.id)))
    return [
        {
            "id": c.id,
            "name": c.name,
            "shift": c.shift,
            "degree": c.degree,
            "modality": c.modality,
            "unit_code": c.unit.code if c.unit else None,
            "unit_name": c.unit.name if c.unit else None,
        }
        for c in courses
    ]


async def _dpo(courses: list[dict[str, Any]]) -> SourceDetails:
    editions = dpo_anuario.editions_overview()
    closed = [item["ano"] for item in editions if not item["preliminar"]]
    preliminary = [item["ano"] for item in editions if item["preliminar"]]
    newest = max((item["ano"] for item in editions), default=None)
    matched_dpo = sum(
        1
        for c in courses
        if dpo_anuario.series_for_followw_course(
            name=c["name"],
            shift=c["shift"],
            unit_code=c["unit_code"],
            unit_name=c["unit_name"],
            degree=c["degree"],
            modality=c["modality"],
        )[1]
    )
    return SourceDetails(
        facts=[
            Fact(
                label="Anos disponíveis",
                value=f"{editions[0]['ano']} a {newest}" if editions else "—",
            ),
            Fact(label="Último ano fechado", value=str(max(closed)) if closed else "—"),
            Fact(
                label="Edição preliminar",
                value=", ".join(map(str, preliminary)) or "nenhuma",
            ),
            Fact(
                label="Próxima edição procurada",
                value=f"ano-base {newest + 1} (ed. {newest + 2})" if newest else "—",
            ),
            Fact(
                label="Referência atual no app",
                value=f"{newest} ({'Edição ' + str(newest + 1) + ' preliminar' if newest in preliminary else 'fechada'})"
                if newest
                else "—",
            ),
            Fact(
                label="Última gravação do arquivo baixado",
                value=_when(dpo_anuario.updated_at()),
            ),
            Fact(
                label="Formato",
                value="JSON por ano (semente versionada + arquivo baixado)",
            ),
            Fact(
                label="Casamento direto Followw ↔ DPO",
                value=f"{_n(matched_dpo)} / {_n(len(courses))} cursos",
            ),
        ],
        tables=[
            Table(
                title="Edições do Anuário",
                columns=[
                    "Ano",
                    "Origem",
                    "Situação",
                    "Cursos",
                    "O que traz",
                    "Arquivo",
                ],
                rows=[
                    [
                        str(item["ano"]),
                        "PDF (lido uma vez)"
                        if item["origem"] == "pdf"
                        else "Página web",
                        "Preliminar" if item["preliminar"] else "Fechada",
                        _n(item["cursos"]),
                        ", ".join(item["campos"]) or "—",
                        "Semente do projeto"
                        if item["arquivo"] == "semente"
                        else "Baixado",
                    ]
                    for item in reversed(editions)
                ],
            )
        ],
        note=(
            "As edições em PDF (até 2019) foram extraídas uma vez e guardadas em JSON; nunca são "
            "relidas. Edição fechada não é baixada de novo; a preliminar é conferida e substituída "
            "quando o DPO publica a final. Anos de PDF não trazem desligamentos, então ficam sem "
            "evasão."
        ),
    )


def _cebraspe(courses: list[dict[str, Any]]) -> SourceDetails:
    ov = cebraspe.overview()
    pas = ov.get("pas_cycles") or []
    pas_params = ov.get("pas_parameters") or []
    vest = ov.get("vestibular_editions") or []
    enem = ov.get("enem_editions") or []
    diag = cebraspe.match_diagnostics(courses) if courses else None
    return SourceDetails(
        facts=[
            Fact(label="Última gravação Cebraspe", value=_when(ov.get("updated_at"))),
            Fact(label="Ciclos do PAS coletados", value=_n(len(pas))),
            Fact(
                label="Subprogramas PAS com Média/DP",
                value=_n(len(pas_params)),
            ),
            Fact(label="Edições do Vestibular coletadas", value=_n(len(vest))),
            Fact(label="Edições do Acesso Enem inspecionadas", value=_n(len(enem))),
            Fact(
                label="Fontes oficiais extras cadastradas",
                value=_n(len(ov.get("extra_sources") or [])),
            ),
            *(
                [
                    Fact(
                        label="Casamento PAS (cursos presenciais)",
                        value=f"{_n(diag['matched_pas'])} / {_n(diag['eligible'])}",
                    ),
                    Fact(
                        label="Casamento Vestibular (presenciais)",
                        value=f"{_n(diag['matched_vestibular'])} / {_n(diag['eligible'])}",
                    ),
                ]
                if diag
                else []
            ),
        ],
        tables=[
            Table(
                title="Boletins coletados direto do Cebraspe",
                columns=[
                    "Via",
                    "Edição / Ciclo",
                    "Situação",
                    "Cursos / Demanda / Vagas",
                ],
                rows=[
                    *[
                        [
                            "PAS",
                            item["ciclo"],
                            "Tabela extraída" if item["cursos"] > 0 else item["status"],
                            f"{_n(item['cursos'])} (dem: {_n(item.get('demanda_cursos'))}, vag: {_n(item.get('vagas_cursos'))})",
                        ]
                        for item in pas
                    ],
                    *[
                        [
                            "Parâmetros PAS",
                            p["ciclo"],
                            p.get("fonte_parametros") or "—",
                            f"Etapas {', '.join(p.get('etapas') or [])}",
                        ]
                        for p in pas_params
                    ],
                    *[
                        [
                            "Vestibular Tradicional",
                            item["edicao"],
                            "Tabela extraída"
                            if item["status"] == "ok"
                            else item["status"],
                            _n(item["cursos"]),
                        ]
                        for item in vest
                    ],
                    *[
                        [
                            "Acesso Enem UnB",
                            item["edicao"],
                            item["status"],
                            _n(item["cursos"]),
                        ]
                        for item in enem
                    ],
                ],
            )
        ],
        note=(
            "Coleta direta em cebraspe.org.br e cdn.cebraspe.org.br a partir de 2018. "
            "Inclui boletins de corte, vagas não preenchidas, demanda por curso e parâmetros oficiais (Média/DP) do PAS."
        ),
    )


async def details(session: AsyncSession) -> dict[str, SourceDetails]:
    courses = await _course_dicts(session)
    return {
        "catalog": await _catalog(session),
        "equivalences": await _equivalences(session),
        "restaurant": await _restaurant(session),
        "transport": SourceDetails(
            note="Horários do Circular lidos da página da Prefeitura da UnB e guardados num arquivo público do servidor."
        ),
        "tamburetei": _tamburetei(),
        "dpo": await _dpo(courses),
        "cebraspe": _cebraspe(courses),
    }
