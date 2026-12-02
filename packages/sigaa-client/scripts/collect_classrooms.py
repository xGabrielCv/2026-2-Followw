"""Coleta as turmas de graduação do semestre, unidade a unidade."""

import asyncio
import sys
from collections.abc import Iterable, Sequence

from _collect import (
    DATA_DIR,
    WORKERS,
    collect_by_unit,
    ensure_free,
    load_units,
    parse_args,
    parse_semester,
    valid_rows,
    write_csv,
)

from sigaa_client import PublicClassroom, SigaaPublicClient, TeachingLevel, Unit

OUTPUT = DATA_DIR / "classrooms.csv"
COLUMNS = (
    "subject_code",
    "number",
    "semester",
    "schedule",
    "room",
    "vacancies",
    "occupied",
    "professors",
)
PROFESSOR_SEPARATOR = "; "


class OfferUnavailable(RuntimeError):
    pass


async def collect_classrooms(
    semester: str | None = None, only: list[str] | None = None, workers: int = WORKERS
) -> list[dict[str, object]]:
    year, period = parse_semester(semester)
    units = await load_units(only)

    async def collect_unit(
        client: SigaaPublicClient, unit: Unit
    ) -> list[PublicClassroom]:
        return await client.classrooms.search(
            unit, level=TeachingLevel.GRADUACAO, year=year, period=period
        )

    found_by_unit = await collect_by_unit(
        units, collect_unit, lambda found: f"{len(found)} turmas", workers
    )
    rows = classroom_rows(found_by_unit.values())
    if not rows:
        raise OfferUnavailable("Nenhuma turma encontrada; nada foi salvo.")

    empty = sum(1 for found in found_by_unit.values() if not found)
    print(f"Unidades sem turmas: {empty} de {len(units)}.")
    return rows


def classroom_rows(
    found: Iterable[Sequence[PublicClassroom]],
) -> list[dict[str, object]]:
    """Uma linha por turma, ordenadas pela chave; a repetida entre unidades vale uma vez."""
    rows: dict[tuple[str, str, str], dict[str, object]] = {}
    shared = 0
    for classrooms in found:
        for classroom in classrooms:
            code = classroom.subject.code
            if code is None:
                continue
            key = (code, classroom.number, classroom.semester)
            if key in rows:
                shared += 1
                continue
            rows[key] = {
                "subject_code": code,
                "number": classroom.number,
                "semester": classroom.semester,
                "schedule": classroom.schedule,
                "room": classroom.room,
                "vacancies": classroom.vacancies,
                "occupied": classroom.occupied,
                "professors": PROFESSOR_SEPARATOR.join(classroom.professors),
            }
    if shared:
        print(f"Turmas em mais de uma unidade: {shared}.")
    return [rows[key] for key in sorted(rows)]


def main():
    args = parse_args(__doc__, OUTPUT)
    ensure_free(args.output)
    try:
        rows = valid_rows(
            asyncio.run(collect_classrooms(args.semester, args.unit, args.workers)),
            ("subject_code", "number", "semester"),
            "turmas",
        )
    except OfferUnavailable:
        print("Oferta não publicada; catálogo preservado.", flush=True)
        sys.exit(3)
    write_csv((args.output, COLUMNS, rows))
    print(f"Salvo em {args.output}: {len(rows)} turmas.")


if __name__ == "__main__":
    main()
