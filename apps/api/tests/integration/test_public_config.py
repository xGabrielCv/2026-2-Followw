import json
from datetime import date

from api import academic_calendar


def test_calendario_coletado_publico_muda_versao_e_nao_exige_configuracao_manual(
    client, tmp_path, monkeypatch
):
    path = tmp_path / "calendar.json"
    monkeypatch.setattr(academic_calendar, "COLLECTED_CALENDAR", path)
    before = client.get("/public/config/version").json()["parts"]["config"]
    entry = {
        "semester": "2033.2",
        "name": "Segundo semestre",
        "period": {"start": "2033-08-08", "end": "2033-12-15"},
        "classes": {
            "start": "2033-08-08",
            "end": "2033-12-15",
            "instructional_days": 100,
        },
        "events": [],
    }
    path.write_text(json.dumps({"semesters": {"2033.2": entry}}), encoding="utf-8")
    response = client.get("/public/config").json()
    assert response["calendar"]["2033.2"] == entry
    assert client.get("/public/config/version").json()["parts"]["config"] != before
    assert academic_calendar.current_regular_semester(date(2033, 9, 10)) == "2033.2"
    assert academic_calendar.semester_progress_percent(date(2033, 9, 10)) is not None


def test_arquivo_de_calendario_invalido_nao_derruba_config_publica(
    client, tmp_path, monkeypatch
):
    path = tmp_path / "calendar.json"
    monkeypatch.setattr(academic_calendar, "COLLECTED_CALENDAR", path)
    path.write_text('{"semesters": false}', encoding="utf-8")
    assert client.get("/public/config").status_code == 200
    assert client.get("/public/config").json()["calendar"] == {}


def test_config_publica_carrega_textos_em_lote_sem_listas_de_rede(client, database):
    from sqlalchemy import event

    from api import public_cache
    from api.db.main import engine
    from api.db.models import SystemText

    with database.begin() as session:
        if session.get(SystemText, "network_brazil_ranges") is None:
            session.add(SystemText(key="network_brazil_ranges", value="10.0.0.0/8"))
    public_cache.clear()
    executed: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):
        executed.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        response = client.get("/public/config")
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)
    assert response.status_code == 200
    assert len(executed) <= 2
    assert all(
        "WHERE system_texts.key IN" in sql for sql in executed if "system_texts" in sql
    )
