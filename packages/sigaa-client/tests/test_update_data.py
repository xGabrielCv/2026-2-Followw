import importlib.util
import subprocess
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
_spec = importlib.util.spec_from_file_location(
    "update_data", ROOT / "scripts" / "update_data.py"
)
update_data = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(update_data)


@pytest.fixture(autouse=True)
def pasta_do_teste(tmp_path, monkeypatch):
    """Os marcadores dizem ao app quando as matrizes foram lidas: teste não os toca."""
    real, fake = ROOT / ".local", tmp_path / ".local"
    (fake / "data").mkdir(parents=True)
    for name, value in vars(update_data).copy().items():
        if isinstance(value, Path) and value.is_relative_to(real):
            monkeypatch.setattr(update_data, name, fake / value.relative_to(real))


HEADER = "subject_code,number,semester,schedule,room,vacancies,occupied,professors\n"


def _csv(path: Path, *rows: str) -> Path:
    path.write_text(HEADER + "".join(f"{row}\n" for row in rows), encoding="utf-8")
    return path


def test_semestre_atual_e_o_proximo_pelo_calendario():
    assert update_data.regular_semesters(date(2026, 11, 8)) == ("2026.2", "2027.1")
    # nas férias de verão vale o último regular
    assert update_data.regular_semesters(date(2027, 1, 20)) == ("2026.2", "2027.1")
    assert update_data.regular_semesters(date(2027, 3, 1)) == ("2027.1", "2027.2")


@pytest.mark.parametrize(
    ("args", "regular", "expected"),
    [
        ([], ("2032.2", "2033.1"), ["2032.2", "2033.1", "2032.4"]),
        (["--offers-only"], ("2032.2", "2033.1"), ["2032.2", "2033.1", "2032.4"]),
        (["--offers-only"], ("2033.1", "2033.2"), ["2033.1", "2033.2"]),
        (["--offer", "2032.4"], ("2032.2", "2033.1"), ["2032.4"]),
    ],
)
def test_ferias_entram_na_coleta_e_sobrevivem_a_rodada_sem_oferta(
    tmp_path, monkeypatch, args, regular, expected
):
    calls = []
    base = _csv(
        tmp_path / "classrooms.csv", "FGA0030,01,2032.4,,,,,", "FGA0030,01,2031.4,,,,,"
    )

    async def calendar():
        pass

    monkeypatch.setattr(update_data.sys, "argv", ["update_data.py", "--no-load", *args])
    monkeypatch.setattr(update_data, "regular_semesters", lambda _: regular)
    monkeypatch.setattr(update_data, "refresh_calendar", calendar)
    monkeypatch.setattr(update_data, "collect_offer", calls.append)
    monkeypatch.setattr(update_data, "collect_professors", lambda: None)
    monkeypatch.setattr(update_data, "refresh_structure", lambda *_: None)
    monkeypatch.setattr(update_data, "run", lambda *args: None)
    monkeypatch.setattr(update_data, "CLASSROOMS", base)
    monkeypatch.setattr(update_data, "LOCAL", tmp_path)
    monkeypatch.setattr(update_data, "STATE", tmp_path / "state.json")
    update_data.main()
    assert calls == expected
    assert "2032.4" in base.read_text()
    if not args:
        assert "2031.4" not in base.read_text()


def test_atualizacao_das_matrizes_e_semanal_sem_cadastrar_semestre(
    tmp_path, monkeypatch
):
    from datetime import UTC, datetime, timedelta

    calls = []
    for name in ("STRUCTURE_UPDATED", "OLD_STRUCTURE_UPDATED"):
        monkeypatch.setattr(update_data, name, tmp_path / name)
    monkeypatch.setattr(update_data, "LOCAL", tmp_path)
    monkeypatch.setattr(update_data, "run", lambda *args: calls.append(args[2:]))
    start = datetime(2033, 11, 10, tzinfo=UTC)

    def at(old_days=7, **elapsed):
        calls.clear()
        update_data.refresh_structure(start + timedelta(**elapsed), old_days)
        return calls[0] if calls else None

    assert at() == ("--inactive", "refresh")  # primeira vez: tudo
    assert at(hours=8) is None
    assert at(days=1) == ("--inactive", "missing")  # no dia a dia, só as ativas
    assert at(days=7) == ("--inactive", "refresh")  # inativas, uma vez por semana
    assert at(days=8) == ("--inactive", "missing")
    # intervalo vencido sem a diária ter vencido: relê só as inativas
    assert at(old_days=1, days=8, hours=1) == ("--only-inactive",)
    assert at(old_days=30, days=9, hours=2) == ("--inactive", "missing")
    assert at(old_days=0, days=60) == ("--inactive", "keep")  # desligado


async def test_calendario_coletado_futuro_e_usado_e_falha_preserva_arquivo(
    tmp_path, monkeypatch
):
    from unb_browser import AcademicCalendar, SemesterCalendar, UnbParseError

    path = tmp_path / "calendar.json"
    monkeypatch.setattr(update_data, "CALENDAR", path)
    entry = SemesterCalendar.model_validate(
        {
            "semester": "2033.2",
            "name": "Segundo semestre",
            "period": {"start": "2033-08-08", "end": "2033-12-15"},
            "classes": {
                "start": "2033-08-08",
                "end": "2033-12-15",
                "instructional_days": 100,
            },
        }
    )

    async def fetch(_self):
        return AcademicCalendar(semesters={entry.semester: entry})

    from unb_browser.calendar import Calendar

    monkeypatch.setattr(Calendar, "fetch_periods", fetch)
    await update_data.refresh_calendar()
    assert update_data.regular_semesters(date(2033, 9, 10)) == ("2033.2", "2034.1")
    before = path.read_bytes()

    async def unavailable(_self):
        raise UnbParseError("Fonte mudou")

    monkeypatch.setattr(Calendar, "fetch_periods", unavailable)
    await update_data.refresh_calendar()
    assert path.read_bytes() == before


def test_juncao_troca_so_as_linhas_do_semestre_e_mantem_a_ordem(tmp_path):
    base = _csv(
        tmp_path / "base.csv",
        "FGA0001,01,2026.2,,,10,5,",
        "FGA0002,01,2027.1,,,10,5,ANTIGA",
    )
    new = _csv(
        tmp_path / "new.csv", "FGA0002,01,2027.1,,,10,7,NOVA", "FGA0000,01,2027.1,,,,,"
    )

    update_data.merge_offer(base, new, "2027.1")

    assert base.read_text(encoding="utf-8").splitlines()[1:] == [
        "FGA0000,01,2027.1,,,,,",
        "FGA0001,01,2026.2,,,10,5,",
        "FGA0002,01,2027.1,,,10,7,NOVA",
    ]


def test_poda_deixa_so_o_semestre_atual_e_o_proximo(tmp_path, monkeypatch):
    base = _csv(
        tmp_path / "classrooms.csv",
        "FGA0001,01,2026.1,,,,,",
        "FGA0001,01,2026.2,,,,,",
        "FGA0001,01,2027.1,,,,,",
    )
    monkeypatch.setattr(update_data, "CLASSROOMS", base)

    update_data.prune_offer({"2026.2", "2027.1"})

    assert [line.split(",")[2] for line in base.read_text().splitlines()[1:]] == [
        "2026.2",
        "2027.1",
    ]


def test_falha_de_coleta_nao_e_tratada_como_oferta_ausente(monkeypatch):
    def falhar(*args, **kwargs):
        raise subprocess.CalledProcessError(1, ["coletor"])

    monkeypatch.setattr(update_data, "run", falhar)
    with pytest.raises(subprocess.CalledProcessError):
        update_data.collect_offer("2026.2")


def test_resposta_vazia_nao_substitui_ultimo_csv_valido(tmp_path):
    base = _csv(tmp_path / "base.csv", "FGA0001,01,2026.2,,,10,5,")
    new = _csv(tmp_path / "new.csv")
    before = base.read_bytes()
    with pytest.raises(ValueError):
        update_data.merge_offer(base, new, "2026.2")
    assert base.read_bytes() == before


def test_atualizacao_manual_de_matrizes_busca_componentes_depois_da_coleta(
    tmp_path, monkeypatch
):
    calls = []
    monkeypatch.setattr(
        update_data.sys, "argv", ["update_data.py", "--curricula-only", "--no-load"]
    )
    monkeypatch.setattr(update_data, "LOCAL", tmp_path)
    monkeypatch.setattr(update_data, "STATE", tmp_path / "update.json")
    monkeypatch.setattr(update_data, "run", lambda *args: calls.append(args))
    update_data.main()
    assert [args[1].name for args in calls] == [
        "collect_curricula.py",
        "collect_subjects.py",
    ]


@pytest.mark.parametrize("scheduled", [True, False])
def test_rodada_agendada_reutiliza_docentes_recentes_e_manual_forca_coleta(
    tmp_path, monkeypatch, scheduled
):
    from datetime import UTC, datetime

    professors = tmp_path / "professors.csv"
    professors.touch()
    marker = tmp_path / "professors.updated"
    marker.write_text(datetime.now(UTC).isoformat(), encoding="ascii")
    calls = []

    async def calendar():
        pass

    argv = ["update_data.py", "--no-load", *(["--scheduled"] if scheduled else [])]
    for name, value in {
        "refresh_calendar": calendar,
        "LOCAL": tmp_path,
        "STATE": tmp_path / "update.json",
        "PROFESSORS": professors,
        "PROFESSORS_UPDATED": marker,
        "refresh_structure": lambda *_: None,
        "collect_offer": lambda _: True,
        "prune_offer": lambda _: None,
        "collect_professors": lambda: calls.append("docentes"),
        "run": lambda *args: None,
    }.items():
        monkeypatch.setattr(update_data, name, value)
    monkeypatch.setattr(update_data.sys, "argv", argv)
    update_data.main()
    assert calls == ([] if scheduled else ["docentes"])
