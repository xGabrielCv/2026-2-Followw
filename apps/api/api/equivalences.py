import csv
from collections.abc import Collection, Mapping
from datetime import date
from functools import lru_cache
from pathlib import Path
from uuid import UUID

from sqlalchemy import (
    ColumnElement,
    func,
    literal,
    literal_column,
    select,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from api.academic_calendar import equivalence_ended, parse_semester, today
from api.db.models import CurriculumEquivalence, Requirements, Subject
from api.db.search import in_list
from api.schemas import normalize

_CURRICULUM_EQUIVALENCES_CSV = (
    Path(__file__).resolve().parents[3]
    / "packages"
    / "sigaa-client"
    / "data"
    / "curriculum_equivalences.csv"
)


def specific_equivalence_end_semesters() -> dict[tuple[int, str], str]:
    """Semestre limite (ex.: `2026.2`) de equivalências específicas por `(curriculum_sigaa_id, subject_code)`."""
    try:
        file = _CURRICULUM_EQUIVALENCES_CSV.stat()
    except OSError:
        return {}
    # A coleta troca o arquivo com a API no ar, e uma regra vence na virada do dia.
    return _read_end_semesters(file.st_mtime_ns, file.st_size, today())


@lru_cache(maxsize=1)
def _read_end_semesters(
    _modified: int, _size: int, _day: date
) -> dict[tuple[int, str], str]:
    result: dict[tuple[int, str], str] = {}
    try:
        with _CURRICULUM_EQUIVALENCES_CSV.open(encoding="utf-8", newline="") as file:
            for row in csv.DictReader(file):
                end_sem = (row.get("end_semester") or "").strip()
                if not end_sem or parse_semester(end_sem) is None:
                    continue
                if equivalence_ended(end_sem):
                    continue
                sigaa_raw = (row.get("curriculum_sigaa_id") or "").strip()
                code_raw = (row.get("subject_code") or "").strip().upper()
                if not sigaa_raw.isdecimal() or not code_raw:
                    continue
                key = (int(sigaa_raw), normalize(code_raw))
                prev = result.get(key)
                if prev is None or (parse_semester(end_sem) or (0, 0)) > (
                    parse_semester(prev) or (0, 0)
                ):
                    result[key] = end_sem
    except OSError:
        return {}
    return result


def merge_equivalences(
    general: Requirements | None, specific: Requirements | None
) -> Requirements | None:
    """Combina equivalências gerais e específicas do currículo sem duplicar grupos."""
    if not specific:
        return general
    if not general:
        return [list(group) for group in specific]
    merged: list[list[str]] = []
    seen: set[frozenset[str]] = set()
    for group in (*general, *specific):
        key = frozenset(normalize(code) for code in group)
        if key not in seen:
            seen.add(key)
            merged.append(list(group))
    return merged


async def load_curriculum_equivalences(
    session: AsyncSession,
    curriculum_id: UUID | None,
    subject_codes: Collection[str],
) -> dict[str, Requirements]:
    """Carrega em lote as equivalências específicas de `curriculum_id` para `subject_codes`."""
    if curriculum_id is None or not subject_codes:
        return {}
    normalized = {normalize(code) for code in subject_codes}
    rows = await session.execute(
        select(
            CurriculumEquivalence.subject_code, CurriculumEquivalence.equivalences
        ).where(
            CurriculumEquivalence.curriculum_id == curriculum_id,
            CurriculumEquivalence.subject_code.in_(normalized),
        )
    )
    return {normalize(code): equivalences for code, equivalences in rows.all()}


def effective_equivalences(
    subject: Subject, specific: Mapping[str, Requirements]
) -> Requirements | None:
    return merge_equivalences(
        subject.equivalences, specific.get(normalize(subject.code))
    )


def curriculum_equivalent_codes_expr() -> ColumnElement[list[str]]:
    return func.jsonb_path_query_array(
        CurriculumEquivalence.equivalences, literal_column("'$[*][*]'"), type_=JSONB
    )


def matches_curriculum_equivalence(
    code: str, curriculum_id: UUID
) -> tuple[ColumnElement[bool], ColumnElement[bool]]:
    """Condições SQL: `Subject` tem `code` como equivalente específico, ou vice-versa."""
    codes_expr = curriculum_equivalent_codes_expr()
    direct = in_list(
        Subject.code,
        select(CurriculumEquivalence.subject_code).where(
            CurriculumEquivalence.curriculum_id == curriculum_id,
            codes_expr.has_key(code),
        ),
    )
    reverse = in_list(
        Subject.code,
        select(func.jsonb_array_elements_text(codes_expr)).where(
            CurriculumEquivalence.curriculum_id == curriculum_id,
            CurriculumEquivalence.subject_code == code,
        ),
    )
    return direct, reverse


async def curriculum_covered_codes(
    session: AsyncSession, curriculum_id: UUID | None, done: Collection[str]
) -> set[str]:
    """Matérias cobertas por equivalência específica de `curriculum_id` em uma consulta."""
    if curriculum_id is None or not done:
        return set()
    done_json = literal(sorted(done), JSONB)
    group = func.jsonb_array_elements(CurriculumEquivalence.equivalences).table_valued(
        "value"
    )
    covered = await session.scalars(
        select(CurriculumEquivalence.subject_code)
        .select_from(CurriculumEquivalence)
        .join(group, true())
        .where(
            CurriculumEquivalence.curriculum_id == curriculum_id,
            func.jsonb_array_length(group.c.value) > 0,
            group.c.value.op("<@")(done_json),
        )
        .distinct()
    )
    return set(covered)
