from datetime import UTC, date, datetime

import pytest

from api.academic_calendar import (
    class_days,
    grades_closed,
    member_status,
    members_closed,
    members_frozen,
)
from api.db.enums import ClassroomStatus


@pytest.mark.parametrize(
    ("dia", "encerrada"), [(date(2026, 12, 22), False), (date(2026, 12, 23), True)]
)
def test_participantes_encerram_tres_dias_depois_do_fim_do_semestre(
    hoje, dia, encerrada
):
    hoje(dia)

    assert members_closed("2026.2") is encerrada


@pytest.mark.parametrize(
    ("synced_at", "congelada"),
    [
        (datetime(2026, 12, 18, tzinfo=UTC), False),
        # 22/12 às 23h em Brasília: ainda na tolerância.
        (datetime(2026, 12, 23, 2, tzinfo=UTC), False),
        (datetime(2026, 12, 23, 3, tzinfo=UTC), True),
    ],
)
def test_participantes_congelam_no_primeiro_sync_depois_da_tolerancia(
    hoje, synced_at, congelada
):
    hoje(date(2026, 12, 30))

    assert members_frozen("2026.2", synced_at) is congelada


def test_semestre_fora_do_calendario_usa_a_ordem_dos_semestres():
    assert members_frozen("2025.2", datetime(2025, 1, 1, tzinfo=UTC))
    assert member_status("2025.2") == ClassroomStatus.CONCLUIDO
    assert not members_closed("2030.1")
    assert member_status("2030.1") == ClassroomStatus.CURSANDO


@pytest.mark.parametrize(
    ("dia", "encerrada"), [(date(2026, 7, 24), False), (date(2026, 7, 25), True)]
)
def test_mencao_encerra_tres_dias_depois_da_consolidacao(hoje, dia, encerrada):
    hoje(dia)

    assert grades_closed("2026.1") is encerrada


def test_dias_letivos_excluem_feriado_e_semana_universitaria():
    days = set(class_days("2026.2"))
    assert date(2026, 8, 10) in days
    assert date(2026, 9, 7) not in days
    assert date(2026, 9, 21) not in days


def test_dias_letivos_cobrem_o_semestre_inteiro_e_so_existem_no_calendario():
    days = list(class_days("2026.2"))
    assert (days[0], days[-1]) == (date(2026, 8, 10), date(2026, 12, 14))
    assert list(class_days("2099.1")) == []


@pytest.mark.parametrize(
    ("dia", "esperado"),
    [
        (date(2028, 2, 5), "2027.2"),
        (date(2028, 3, 15), "2028.1"),
        (date(2029, 9, 10), "2029.2"),
        (date(2035, 1, 20), "2034.2"),
    ],
)
def test_estima_semestres_regulares_apos_calendario_estatico(hoje, dia, esperado):
    from api.academic_calendar import (
        current_regular_semester,
        estimate_regular_semester,
    )

    hoje(dia)
    assert estimate_regular_semester(dia) == esperado
    assert current_regular_semester() == esperado


def test_calendario_mesclado_controla_matricula_e_progresso(hoje):
    import json

    from api.academic_calendar import (
        is_enrollment_period,
        merged_calendar,
        semester_progress_percent,
    )

    custom = {
        "2030.1": {
            "semester": "2030.1",
            "name": "2030.1",
            "period": {"start": "2030-03-01", "end": "2030-07-15"},
            "classes": {
                "start": "2030-03-01",
                "end": "2030-07-10",
                "instructional_days": 100,
            },
            "events": [
                {
                    "id": "enrollment",
                    "name": "Matrícula regular",
                    "start_date": "2030-03-01",
                    "end_date": "2030-03-05",
                    "category": "enrollment",
                }
            ],
        }
    }
    cal = merged_calendar(json.dumps(custom))
    hoje(date(2030, 3, 3))
    assert is_enrollment_period("2030.1", calendar=cal) is True
    hoje(date(2030, 5, 10))
    assert is_enrollment_period("2030.1", calendar=cal) is False
    assert semester_progress_percent(calendar=cal) >= 50


def test_calendario_padrao_reaproveita_leitura_em_memoria_ate_mudar_arquivo(
    monkeypatch,
):
    from pathlib import Path

    from api import academic_calendar

    leituras = 0
    original = Path.read_text

    def contando(self: Path, *args, **kwargs):
        nonlocal leituras
        if self == academic_calendar.COLLECTED_CALENDAR:
            leituras += 1
        return original(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", contando)
    for _ in range(25):
        assert academic_calendar.default_calendar().list_semesters()
    assert leituras <= 1


def test_cache_de_aulas_nao_restaura_prazos_ou_periodo_antigos(tmp_path, monkeypatch):
    import json

    from unb_browser import load_academic_calendar

    from api import academic_calendar

    entry = load_academic_calendar().semesters["2026.2"].model_dump(mode="json")
    entry["period"]["end"] = "2026-12-18"
    entry["events"] = []
    cache = tmp_path / "calendar.json"
    cache.write_text(json.dumps({"semesters": {"2026.2": entry}}), encoding="utf-8")
    monkeypatch.setattr(academic_calendar, "COLLECTED_CALENDAR", cache)
    monkeypatch.setattr(academic_calendar, "_COLLECTED_CACHE", None)
    loaded = academic_calendar.default_calendar()
    assert loaded.semesters["2026.2"].period.end == date(2026, 12, 19)
    assert loaded.semesters["2026.2"].events
    assert loaded.holidays


def test_operacao_multi_ano_dinamica_em_2028_e_2029_sem_semestre_fixo(hoje):
    from api.academic_calendar import (
        current_regular_semester,
        shift_regular_semester,
    )
    from api.modules.materials.service import oldest_semester

    hoje(date(2028, 4, 15))
    assert current_regular_semester() == "2028.1"
    assert shift_regular_semester("2028.1", 1) == "2028.2"
    assert oldest_semester() == "2025.2"

    hoje(date(2029, 10, 10))
    assert current_regular_semester() == "2029.2"
    assert shift_regular_semester("2029.2", 1) == "2030.1"
    assert oldest_semester() == "2027.1"


def test_janela_desbloqueio_inclui_dois_iniciados_proximo_e_verao(hoje):
    from unb_browser import AcademicCalendar, SemesterCalendar

    from api.academic_calendar import unlock_semesters

    cal = AcademicCalendar(
        semesters={
            "2025.2": SemesterCalendar.model_validate(
                {
                    "semester": "2025.2",
                    "name": "2025.2",
                    "period": {"start": "2025-08-01", "end": "2025-12-15"},
                    "classes": {
                        "start": "2025-08-01",
                        "end": "2025-12-10",
                        "instructional_days": 90,
                    },
                    "events": [],
                }
            ),
            "2026.1": SemesterCalendar.model_validate(
                {
                    "semester": "2026.1",
                    "name": "2026.1",
                    "period": {"start": "2026-03-01", "end": "2026-07-15"},
                    "classes": {
                        "start": "2026-03-01",
                        "end": "2026-07-10",
                        "instructional_days": 90,
                    },
                    "events": [],
                }
            ),
            "2026.2": SemesterCalendar.model_validate(
                {
                    "semester": "2026.2",
                    "name": "2026.2",
                    "period": {"start": "2026-08-10", "end": "2026-12-15"},
                    "classes": {
                        "start": "2026-08-10",
                        "end": "2026-12-10",
                        "instructional_days": 90,
                    },
                    "events": [],
                }
            ),
            "2026.4": SemesterCalendar.model_validate(
                {
                    "semester": "2026.4",
                    "name": "2026.4",
                    "period": {"start": "2027-01-05", "end": "2027-02-15"},
                    "classes": {
                        "start": "2027-01-05",
                        "end": "2027-02-10",
                        "instructional_days": 30,
                    },
                    "events": [],
                }
            ),
            "2027.1": SemesterCalendar.model_validate(
                {
                    "semester": "2027.1",
                    "name": "2027.1",
                    "period": {"start": "2027-03-10", "end": "2027-07-20"},
                    "classes": {
                        "start": "2027-03-10",
                        "end": "2027-07-15",
                        "instructional_days": 90,
                    },
                    "events": [],
                }
            ),
        },
        holidays=(),
    )

    hoje(date(2026, 9, 1))
    assert unlock_semesters(calendar=cal) == ["2026.1", "2026.2", "2026.4", "2027.1"]


def test_equivalencia_especifica_encerra_ao_fim_inclusivo_do_semestre(hoje):
    from api.academic_calendar import equivalence_ended

    hoje(date(2026, 12, 19))
    assert equivalence_ended("2026.2") is False

    hoje(date(2026, 12, 20))
    assert equivalence_ended("2026.2") is True
