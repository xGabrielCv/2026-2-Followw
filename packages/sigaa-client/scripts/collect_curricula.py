"""Coleta todas as matrizes curriculares e salva os CSVs de matrizes e componentes usados pelo seed."""

import argparse
import asyncio
import csv
from datetime import date
from pathlib import Path
from typing import NamedTuple

from _collect import (
    DATA_DIR,
    NETWORK_ERRORS,
    WORKERS,
    ensure_free,
    run_pool,
    with_retries,
    write_csv,
)

from sigaa_client import Curriculum, CurriculumSummary, SigaaPublicClient

MATRIX_COLUMNS = (
    "sigaa_id",
    "course_sigaa_id",
    "code",
    "created_year",
    "active",
    "shift",
    "valid_from",
    "matrix",
    "total_workload",
    "required_workload",
    "optional_min_workload",
    "complementary_min_workload",
    "elective_max_workload",
    "period_max_workload",
    "period_min_workload",
    "min_semesters",
    "avg_semesters",
    "max_semesters",
)
COMPONENT_COLUMNS = (
    "course_sigaa_id",
    "curriculum_sigaa_id",
    "period",
    "kind",
    "subject_codes",
)
DELAY = 0.3
# o que fazer com as matrizes inativas: reler todas, buscar só as que faltam ou não buscar
INACTIVE_MODES = ("refresh", "missing", "keep")


class Stored(NamedTuple):
    """Matriz já gravada nos CSVs, reaproveitada sem ser relida no SIGAA."""

    matrix: dict[str, str]
    components: list[dict[str, str]]


def read_stored(directory: Path) -> dict[tuple[int, int], Stored]:
    matrices = directory / "curricula.csv"
    components = directory / "curriculum_components.csv"
    if not matrices.is_file() or not components.is_file():
        return {}
    with matrices.open(encoding="utf-8", newline="") as file:
        stored = {
            (int(row["course_sigaa_id"]), int(row["sigaa_id"])): Stored(row, [])
            for row in csv.DictReader(file)
        }
    with components.open(encoding="utf-8", newline="") as file:
        for row in csv.DictReader(file):
            key = (int(row["course_sigaa_id"]), int(row["curriculum_sigaa_id"]))
            if key in stored:
                stored[key].components.append(row)
    return stored


def _with_status(item: Stored, active: bool) -> Stored:
    return item._replace(matrix=item.matrix | {"active": str(active).lower()})


def select_curricula(
    items: list[CurriculumSummary], year: int, latest_only: bool = False
) -> list[CurriculumSummary]:
    """Todas as matrizes publicadas, ativas ou não: o SIGAA não diz quais ainda têm alunos.

    Com `latest_only`, só a ativa mais recente de cada turno.
    """
    selected = [] if latest_only else list(items)
    if latest_only:
        for shift in {item.shift for item in items if item.active}:
            active = [item for item in items if item.active and item.shift == shift]
            current = [item for item in active if item.created_year <= year] or active
            newest = max(item.created_year for item in current)
            selected.extend(item for item in current if item.created_year == newest)
    return sorted(selected, key=lambda item: (item.created_year, item.sigaa_id))


async def collect_curricula(
    courses_path: Path = DATA_DIR / "courses.csv",
    *,
    year: int | None = None,
    latest_only: bool = False,
    only: list[int] | None = None,
    workers: int = WORKERS,
    stored: dict[tuple[int, int], Stored] | None = None,
    inactive: str = "refresh",
    only_inactive: bool = False,
) -> list[Curriculum | Stored]:
    """`stored` é o que os CSVs já têm: nada dali se perde, mesmo sem ser relido."""
    stored = {} if latest_only else stored or {}
    year = year if year is not None else date.today().year
    with courses_path.open(encoding="utf-8", newline="") as file:
        courses = {int(row["id"]): row["name"] for row in csv.DictReader(file)}
    if only:
        unknown = set(only) - courses.keys()
        if unknown:
            raise ValueError(f"Cursos ausentes no CSV: {sorted(unknown)}")
        courses = {key: value for key, value in courses.items() if key in only}

    done: list[int] = []

    async def collect_course(
        client: SigaaPublicClient, course_id: int
    ) -> list[Curriculum | Stored]:
        async def step() -> list[Curriculum | Stored]:
            listed = await client.curricula.list_curricula(course_id)
            collected: list[Curriculum | Stored] = []
            for summary in select_curricula(listed, year, latest_only):
                saved = stored.get((course_id, summary.sigaa_id))
                if summary.active:
                    read = not (only_inactive and saved)
                else:
                    read = inactive == "refresh" or (
                        inactive == "missing" and not saved
                    )
                if read:
                    collected.append(
                        await client.curricula.get_curriculum(
                            course_id, summary.sigaa_id
                        )
                    )
                    await asyncio.sleep(DELAY)
                elif saved:
                    collected.append(_with_status(saved, summary.active))
            # o que saiu da lista do SIGAA continua no histórico, como inativa
            gone = {(course_id, item.sigaa_id) for item in listed}
            collected.extend(
                _with_status(item, False)
                for key, item in stored.items()
                if key[0] == course_id and key not in gone
            )
            return collected

        try:
            collected = await with_retries(step, course_id)
        except NETWORK_ERRORS as error:
            raise RuntimeError(
                f"Falha no curso {course_id}; dataset não foi substituído: {error}"
            ) from error
        done.append(course_id)
        print(
            f"[{len(done)}/{len(courses)}] {course_id} ({courses[course_id]}): "
            f"{len(collected)} currículos",
            flush=True,
        )
        return collected

    found = await run_pool(sorted(courses), collect_course, workers)
    results = [item for collected in found for item in collected]
    if not results:
        raise RuntimeError("Nenhum currículo encontrado; dataset não foi substituído.")
    return results


def write_csvs(curricula: list[Curriculum | Stored], directory: Path) -> None:
    matrices = []
    components = []
    for item in curricula:
        if isinstance(item, Stored):
            matrices.append(
                {column: item.matrix.get(column) for column in MATRIX_COLUMNS}
            )
            components.extend(
                {column: row.get(column) for column in COMPONENT_COLUMNS}
                for row in item.components
            )
            continue
        matrices.append(item.model_dump() | {"active": str(item.active).lower()})
        groups = [
            (group.period, "required", group.required)
            for group in item.required_by_period
        ]
        groups += [
            (0, "optional", item.optional),
            (None, "complementary", item.complementary),
        ]
        for period, kind, codes in groups:
            if kind == "complementary" and not codes:
                continue
            components.append(
                {
                    "course_sigaa_id": item.course_sigaa_id,
                    "curriculum_sigaa_id": item.sigaa_id,
                    "period": period,
                    "kind": kind,
                    "subject_codes": " ".join(codes),
                }
            )
    write_csv(
        (directory / "curricula.csv", MATRIX_COLUMNS, matrices),
        (directory / "curriculum_components.csv", COMPONENT_COLUMNS, components),
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--courses", type=Path, default=DATA_DIR / "courses.csv")
    parser.add_argument("--output-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--year", type=int, default=date.today().year)
    parser.add_argument("--latest-only", action="store_true")
    parser.add_argument(
        "--inactive",
        choices=INACTIVE_MODES,
        default="refresh",
        help="matrizes inativas: reler todas, buscar só as que faltam ou não buscar.",
    )
    parser.add_argument(
        "--only-inactive", action="store_true", help="relê só as matrizes inativas."
    )
    parser.add_argument("--course", type=int, action="append")
    parser.add_argument("--workers", type=int, default=WORKERS)
    args = parser.parse_args()
    if args.course and args.output_dir.resolve() == DATA_DIR.resolve():
        parser.error(
            "--course exige --output-dir para não substituir o dataset completo."
        )
    ensure_free(
        args.output_dir / "curricula.csv",
        args.output_dir / "curriculum_components.csv",
    )
    curricula = asyncio.run(
        collect_curricula(
            args.courses,
            year=args.year,
            latest_only=args.latest_only,
            only=args.course,
            workers=args.workers,
            stored=read_stored(args.output_dir),
            inactive=args.inactive,
            only_inactive=args.only_inactive,
        )
    )
    write_csvs(curricula, args.output_dir)
    print(
        f"Salvo em {args.output_dir}: {len(curricula)} currículos e seus componentes."
    )


if __name__ == "__main__":
    main()
