"""Zera o estado do painel no banco E2E, para uma jornada não herdar o que a outra mudou."""

import os
import re

import psycopg


def reset():
    name = os.environ.get("FOLLOWW_E2E_DATABASE", "")
    if not re.fullmatch(r"followw_e2e_[a-f0-9]{12}", name):
        raise SystemExit("Reinício recusado: não é um banco E2E.")
    with psycopg.connect(
        os.environ.get(
            "FOLLOWW_E2E_POSTGRES", "postgresql://postgres@127.0.0.1:5432/postgres"
        ),
        dbname=name,
    ) as db:
        row = db.execute(
            "SELECT shobj_description(oid, 'pg_database') FROM pg_database "
            "WHERE datname=current_database()"
        ).fetchone()
        if row is None or row[0] != "followw:e2e:discardable":
            raise SystemExit(
                "Reinício recusado: marcador de banco descartável ausente."
            )
        db.execute(
            "TRUNCATE admin_accounts, admin_sessions, system_flags, system_texts, pending_submissions, network_bans CASCADE"
        )


if __name__ == "__main__":
    reset()
