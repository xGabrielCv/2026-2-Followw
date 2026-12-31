"""Coluna, índice ou regra nova em tabela existente precisa chegar também aos bancos já criados."""

from collections.abc import Iterator
from pathlib import Path
from runpy import run_path

import pytest
from sqlalchemy import Connection, Engine, create_engine, text

from api.db.main import create_schema
from api.testing_database import require_test_database

TABLES: str = run_path(str(Path(__file__).with_name("esquema_inicial.py")))["TABLES"]

# `text` e `varchar` sem tamanho são o mesmo tipo na prática; as atualizações usam `text`.
_COLUMNS = """
SELECT c.relname || '.' || a.attname,
       replace(format_type(a.atttypid, a.atttypmod), 'character varying', 'text')
       || CASE WHEN a.attnotnull THEN ' not null' ELSE '' END
FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
  AND a.attnum > 0 AND NOT a.attisdropped
"""
_RULES = {
    "restrição": """
        SELECT conrelid::regclass || '.' || conname,
               replace(pg_get_constraintdef(oid), 'character varying', 'text')
        FROM pg_constraint
        WHERE connamespace = 'public'::regnamespace AND contype <> 'n'
    """,
    "índice": "SELECT indexname, replace(indexdef, 'character varying', 'text') FROM pg_indexes WHERE schemaname = 'public'",
    "tipo": """
        SELECT t.typname, string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
        FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid GROUP BY 1
    """,
    "política": """
        SELECT tablename || '.' || policyname, concat_ws(' | ', cmd, qual, with_check)
        FROM pg_policies WHERE schemaname = 'public'
    """,
    "proteção": """
        SELECT relname, relrowsecurity || ' ' || relforcerowsecurity FROM pg_class
        WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
    """,
    "gatilho": """
        SELECT tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid)
        FROM pg_trigger WHERE NOT tgisinternal
    """,
}


def _schema(connection: Connection) -> dict[tuple[str, str], str]:
    found = {
        ("coluna", name): definition
        for name, definition in connection.execute(text(_COLUMNS))
    }
    for kind, query in _RULES.items():
        for name, definition in connection.execute(text(query)):
            found[(kind, str(name))] = definition
    return found


@pytest.fixture
def old_database(postgres: Engine, worker_id: str) -> Iterator[Engine]:
    """Banco com as tabelas da primeira versão, sem nenhuma atualização."""
    name = f"followw_test_esquema_{worker_id}"
    require_test_database(name)
    control = create_engine(
        postgres.url.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    old = create_engine(postgres.url.set(database=name))
    try:
        with control.connect() as connection:
            connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            connection.execute(text(f'CREATE DATABASE "{name}"'))
        with old.begin() as connection:
            connection.exec_driver_sql(TABLES)
        yield old
    finally:
        old.dispose()
        with control.connect() as connection:
            connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        control.dispose()


def _update(postgres: Engine, old: Engine) -> None:
    # O papel da aplicação vale para o servidor inteiro: um processo do xdist por vez.
    gate = create_engine(postgres.url.set(database="postgres"))
    try:
        with gate.begin() as lock:
            lock.execute(text("SELECT pg_advisory_xact_lock(865942117)"))
            with old.begin() as connection:
                create_schema(connection)
    finally:
        gate.dispose()


def test_banco_antigo_atualizado_fica_igual_ao_novo(postgres, old_database):
    with old_database.connect() as connection:
        before = _schema(connection)
    _update(postgres, old_database)
    with postgres.connect() as connection:
        expected = _schema(connection)
    with old_database.connect() as connection:
        updated = _schema(connection)

    assert len(before) < len(expected)
    assert {
        key: (updated.get(key), definition)
        for key, definition in expected.items()
        if updated.get(key) != definition
    } == {}
    assert updated.keys() - expected.keys() == set()


def test_atualizar_de_novo_nao_muda_nada(postgres, old_database):
    _update(postgres, old_database)
    with old_database.connect() as connection:
        first = _schema(connection)
    _update(postgres, old_database)
    with old_database.connect() as connection:
        assert _schema(connection) == first


def test_dados_antigos_continuam_depois_de_atualizar(postgres, old_database):
    with old_database.begin() as connection:
        connection.execute(text("INSERT INTO units (id, name) VALUES (1, 'FCTE')"))
        connection.execute(
            text(
                "INSERT INTO courses (id, unit_id, name) VALUES (7, 1, 'ENGENHARIA DE SOFTWARE')"
            )
        )
    _update(postgres, old_database)
    with old_database.connect() as connection:
        course = connection.execute(
            text("SELECT id, name, shift, degree, modality FROM courses")
        ).one()
    assert tuple(course) == (
        7,
        "ENGENHARIA DE SOFTWARE",
        "DIURNO",
        "Bacharelado",
        "Presencial",
    )
