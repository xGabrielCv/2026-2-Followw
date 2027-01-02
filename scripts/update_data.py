"""Atualiza os dados públicos do SIGAA: turmas regulares e de férias, componentes
novos que elas citam e o catálogo de docentes. Depois carrega só o que mudou no banco.

Os CSVs mantêm o semestre atual, o próximo e as férias entre eles. Cada atualização muda
apenas as linhas alteradas e o tamanho não cresce com o tempo. Períodos de aulas publicados
pela SAA complementam o calendário embutido; matrizes ativas são revistas todo dia e as inativas, por padrão, uma vez por semana.

    uv run python scripts/update_data.py                # tudo
    uv run python scripts/update_data.py --offer 2027.1 # só as turmas de um semestre
    uv run python scripts/update_data.py --professors   # só os docentes
"""

import argparse
import asyncio
import csv
import json
import os
import subprocess
import sys
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
from unb_browser import (
    AcademicCalendar,
    UnbBrowser,
    UnbParseError,
    estimate_regular_semester,
    load_academic_calendar,
)

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "packages" / "sigaa-client" / "scripts"
DATA = ROOT / "packages" / "sigaa-client" / "data"
CLASSROOMS = DATA / "classrooms.csv"
LOCAL = ROOT / ".local"
PROFESSORS = LOCAL / "data" / "professors.csv"
STATE = LOCAL / "update.json"
CALENDAR = LOCAL / "data" / "academic_calendar.json"
STRUCTURE_UPDATED = LOCAL / "catalog-structure.updated"
OLD_STRUCTURE_UPDATED = LOCAL / "catalog-old-structure.updated"
OLD_CURRICULA_DAYS = 7
PROFESSORS_UPDATED = LOCAL / "catalog-professors.updated"
API = ROOT / "apps" / "api"
_institutional_calls = 0
_calls_measured = False


def read_calendar() -> AcademicCalendar:
    base = load_academic_calendar()
    try:
        collected = AcademicCalendar.model_validate_json(
            CALENDAR.read_text(encoding="utf-8")
        )
    except OSError, ValueError:
        return base
    return AcademicCalendar(semesters={**base.semesters, **collected.semesters})


async def refresh_calendar(*, strict: bool = False) -> None:
    global _institutional_calls, _calls_measured
    _institutional_calls += 1
    _calls_measured = True
    try:
        async with UnbBrowser() as browser:
            published = await browser.calendar.fetch_periods()
    except httpx.HTTPError, UnbParseError:
        if strict:
            raise
        print(
            "Calendário indisponível: mantida a última publicação válida.", flush=True
        )
        return
    semesters = dict(read_calendar().semesters)
    for key, entry in published.semesters.items():
        if previous := semesters.get(key):
            classes = entry.classes
            if not classes.instructional_days:
                classes = classes.model_copy(
                    update={"instructional_days": previous.classes.instructional_days}
                )
            entry = previous.model_copy(
                update={
                    "classes": classes,
                    "period": previous.period.model_copy(
                        update={
                            "start": min(previous.period.start, classes.start),
                            "end": max(previous.period.end, classes.end),
                        }
                    ),
                }
            )
        semesters[key] = entry
    CALENDAR.parent.mkdir(parents=True, exist_ok=True)
    temporary = CALENDAR.with_suffix(".tmp")
    temporary.write_text(
        AcademicCalendar(semesters=semesters).model_dump_json(), encoding="utf-8"
    )
    temporary.replace(CALENDAR)


def recently_updated(
    marker: Path, now: datetime, window: timedelta = timedelta(days=7)
) -> bool:
    try:
        previous = datetime.fromisoformat(marker.read_text(encoding="ascii"))
        return previous.tzinfo is not None and timedelta(0) <= now - previous < window
    except OSError, ValueError:
        return False


def refresh_structure(now: datetime, old_days: int = OLD_CURRICULA_DAYS) -> None:
    """Matrizes ativas todo dia; inativas a cada `old_days` dias (0: só as que faltam ficam de fora)."""
    # A folga cobre a rodada que começa antes do horário da anterior.
    daily = not recently_updated(STRUCTURE_UPDATED, now, timedelta(hours=20))
    old = old_days > 0 and not recently_updated(
        OLD_STRUCTURE_UPDATED, now, timedelta(days=old_days, hours=-4)
    )
    if daily:
        mode = "refresh" if old else "missing" if old_days else "keep"
        collect_structure(now, "--inactive", mode)
    elif old:
        collect_structure(now, "--only-inactive")


def collect_structure(now: datetime, *options: str) -> None:
    run(sys.executable, SCRIPTS / "collect_curricula.py", *options)
    LOCAL.mkdir(exist_ok=True)
    if "--only-inactive" not in options:
        STRUCTURE_UPDATED.write_text(now.isoformat(), encoding="ascii")
    if "--only-inactive" in options or "refresh" in options:
        OLD_STRUCTURE_UPDATED.write_text(now.isoformat(), encoding="ascii")


def regular_semesters(today: date) -> tuple[str, str]:
    """O semestre regular em curso (ou o último, nas férias) e o seguinte."""
    regular = [
        semester
        for semester in read_calendar().list_semesters()
        if semester.semester[-1] in "12"
    ]
    started = sorted(
        s.semester for s in regular if s.period.start <= today <= s.period.end
    )
    current = started[-1] if started else estimate_regular_semester(today)
    year, term = map(int, current.split("."))
    return current, f"{year}.2" if term == 1 else f"{year + 1}.1"


def report_stage(stage: str) -> None:
    if filename := os.environ.get("FOLLOWW_CATALOG_PROGRESS"):
        path = Path(filename)
        path.write_text(stage, encoding="ascii")


def run(*args: str | Path, cwd: Path = ROOT) -> None:
    global _institutional_calls, _calls_measured
    report_stage(Path(args[1]).stem)
    print("$", *args, flush=True)
    with tempfile.TemporaryDirectory() as directory:
        counter = Path(directory) / "calls"
        try:
            subprocess.run(
                [str(arg) for arg in args],
                cwd=cwd,
                check=True,
                env={**os.environ, "FOLLOWW_PUBLIC_COUNTER": str(counter)},
            )
        finally:
            if counter.exists():
                _institutional_calls += int(counter.read_text(encoding="ascii"))
                _calls_measured = True


def collect_offer(semester: str) -> bool:
    """Coleta as turmas do semestre e as troca no CSV; `False` se a oferta não saiu."""
    with tempfile.TemporaryDirectory() as folder:
        output = Path(folder) / "classrooms.csv"
        try:
            run(
                sys.executable,
                SCRIPTS / "collect_classrooms.py",
                "--semester",
                semester,
                "--output",
                output,
            )
        except subprocess.CalledProcessError as error:
            if error.returncode != 3:
                raise
            # O coletor falha sem nenhuma turma: a oferta ainda não foi publicada.
            print(f"Sem oferta de {semester} no SIGAA.", flush=True)
            return False
        merge_offer(CLASSROOMS, output, semester)
    return True


def merge_offer(base: Path, new: Path, semester: str) -> None:
    """Troca as linhas do semestre pelas novas, na ordem do coletor."""
    with base.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        columns = reader.fieldnames or []
        rows = [row for row in reader if row["semester"] != semester]
    with new.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames != columns:
            raise ValueError("Colunas inesperadas na oferta; catálogo preservado.")
        collected = list(reader)
    if not collected or any(row["semester"] != semester for row in collected):
        raise ValueError("Oferta vazia ou semestre inesperado; catálogo preservado.")
    keys = [(row["subject_code"], row["number"], row["semester"]) for row in collected]
    if len(set(keys)) != len(keys):
        raise ValueError("Turmas repetidas na coleta; catálogo preservado.")
    rows += collected
    rows.sort(key=lambda row: (row["subject_code"], row["number"], row["semester"]))
    temporary = base.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    temporary.replace(base)


def prune_offer(keep: set[str]) -> None:
    """Descarta as ofertas de fora da janela de coleta."""
    with CLASSROOMS.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        columns = reader.fieldnames or []
        rows = [row for row in reader if row["semester"] in keep]
    temporary = CLASSROOMS.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=columns, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    temporary.replace(CLASSROOMS)


def collect_professors() -> None:
    PROFESSORS.parent.mkdir(parents=True, exist_ok=True)
    run(
        sys.executable,
        SCRIPTS / "collect_professors.py",
        "--output",
        PROFESSORS,
    )


def load_database(professors: bool) -> dict:
    """O seed só cria o que falta e atualiza o que mudou (upsert)."""
    # O processo normal não precisa de DDL nem da conta de manutenção para atualizar o catálogo.
    report_stage("load_database")
    code = (
        "import asyncio,json; from api.db.seed.run import sync_catalog; print(json.dumps(asyncio.run(sync_catalog("
        + repr(str(PROFESSORS) if professors and PROFESSORS.exists() else None)
        + "))))"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=API,
        env=os.environ,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


# 21 fatias = 3 rodadas por dia durante 7 dias.
SUBJECT_SHARES = 21


def subject_share(now: datetime) -> str:
    """Fatia da rodada atual: muda a cada 8 horas e volta ao começo depois de uma semana."""
    return f"{int(now.timestamp() // (8 * 3600)) % SUBJECT_SHARES}/{SUBJECT_SHARES}"


def main() -> None:
    global _institutional_calls, _calls_measured
    _institutional_calls, _calls_measured = 0, False
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offer", action="append", help="AAAA.P; repetível.")
    parser.add_argument("--professors", action="store_true")
    parser.add_argument(
        "--scheduled",
        action="store_true",
        help="Reutiliza docentes se j? atualizados na semana.",
    )
    parser.add_argument("--offers-only", action="store_true")
    parser.add_argument("--subjects-only", action="store_true")
    parser.add_argument(
        "--refresh-share", help="com --subjects-only, relê só a fatia K/N."
    )
    parser.add_argument("--curricula-only", action="store_true")
    parser.add_argument("--old-curricula-only", action="store_true")
    parser.add_argument(
        "--old-curricula-days",
        type=int,
        default=OLD_CURRICULA_DAYS,
        help="intervalo para reler as matrizes inativas; 0 não relê.",
    )
    parser.add_argument("--units-only", action="store_true")
    parser.add_argument("--calendar-only", action="store_true")
    parser.add_argument(
        "--no-load", action="store_true", help="só atualiza os CSVs, sem o banco."
    )
    args = parser.parse_args()
    stale_steps = 0

    def optional_step(step, *needed: str) -> None:
        """Na rotina, uma etapa de apoio que falha não derruba o resto se há dado anterior."""
        nonlocal stale_steps
        try:
            step()
        except subprocess.CalledProcessError:
            if not all((DATA / name).is_file() for name in needed):
                raise
            stale_steps += 1
            print(f"Etapa adiada; mantidos {', '.join(needed)}.", flush=True)

    if args.calendar_only:
        report_stage("calendar")
        asyncio.run(refresh_calendar(strict=True))
        return

    everything = not any(
        (
            args.offer,
            args.professors,
            args.offers_only,
            args.subjects_only,
            args.curricula_only,
            args.old_curricula_only,
            args.units_only,
        )
    )
    now = datetime.now(UTC)
    refresh_professors = args.professors or (
        everything
        and (
            not args.scheduled
            or not PROFESSORS.exists()
            or not recently_updated(PROFESSORS_UPDATED, now)
        )
    )
    if everything or args.offers_only:
        report_stage("calendar")
        asyncio.run(refresh_calendar())
    current, upcoming = regular_semesters(
        datetime.now(ZoneInfo("America/Sao_Paulo")).date()
    )
    offers = args.offer or []
    if everything or (args.offers_only and not args.offer):
        offers = [current, upcoming]
        if current.endswith(".2"):
            offers.append(f"{current[:4]}.4")
    if args.units_only:
        run(sys.executable, SCRIPTS / "collect_units.py")
    if everything:
        optional_step(
            lambda: run(sys.executable, SCRIPTS / "collect_units.py"), "units.csv"
        )
        optional_step(
            lambda: refresh_structure(datetime.now(UTC), args.old_curricula_days),
            "courses.csv",
            "curricula.csv",
            "curriculum_components.csv",
        )
    collected = [semester for semester in offers if collect_offer(semester)]
    if everything:
        prune_offer(set(offers))
    if args.curricula_only:
        # "Sincronizar agora" das matrizes atuais; as antigas têm a própria opção.
        collect_structure(
            datetime.now(UTC),
            "--inactive",
            "missing" if args.old_curricula_days else "keep",
        )
    if args.old_curricula_only:
        collect_structure(datetime.now(UTC), "--only-inactive")
    curricula = args.curricula_only or args.old_curricula_only
    if collected or args.subjects_only or everything or curricula:
        # Componentes novos citados pelas turmas. A releitura dos já conhecidos (equivalências e
        # requisitos) é a fonte própria do agendador; na rotina rodada à mão ela vem junto, em fatias.
        extra = ["--refresh"] if args.subjects_only else []
        if args.subjects_only and args.refresh_share:
            extra = ["--refresh-share", args.refresh_share]
        elif everything and not args.scheduled:
            extra = ["--refresh-share", subject_share(datetime.now(UTC))]
        run(sys.executable, SCRIPTS / "collect_subjects.py", *extra)
    if refresh_professors:
        collect_professors()
    metrics = {} if args.no_load else load_database(professors=refresh_professors)
    if refresh_professors and not args.no_load:
        PROFESSORS_UPDATED.write_text(datetime.now(UTC).isoformat(), encoding="ascii")
    if _calls_measured:
        metrics["institutional_calls"] = _institutional_calls
    if stale_steps:
        metrics["stale_steps"] = stale_steps

    LOCAL.mkdir(exist_ok=True)
    STATE.write_text(
        json.dumps(
            {
                "updated_at": datetime.now(UTC).isoformat(timespec="seconds"),
                "offers": collected,
                "professors": refresh_professors,
                "metrics": metrics,
            }
        ),
        encoding="utf-8",
    )
    print("Dados atualizados.", flush=True)


if __name__ == "__main__":
    main()
