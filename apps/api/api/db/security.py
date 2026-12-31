"""Papel restrito da aplicação e Row-Level Security.

Quem cria o esquema (`db-init`, CLI do administrador) usa a conta de manutenção. A API usa o papel
`followw_app`: sem SUPERUSER, sem BYPASSRLS, sem dono das tabelas. As políticas abaixo valem mesmo
que um erro de código esqueça uma checagem. RLS não substitui consultas parametrizadas: um SQL
injetado ainda poderia chamar `set_config`, por isso o esquema também limita os comandos (log só
de inserção) e todo SQL do projeto é parametrizado.

Classificação das tabelas:
  catálogo público ........ leitura e sincronização, sem DDL nem exclusão do catálogo base
  comunidade pseudônima ... escrita por escopo e autoria, conforme a operação
  chamados e mensagens .... RLS: posse da chave verificada pelo banco, notas internas ocultas
  contas e sessões admin .. RLS: só no escopo `/admin`
  log de auditoria ........ RLS e sem UPDATE/DELETE: só se acrescenta
  flags e textos .......... leitura pública; escrita só no escopo `/admin`
  sincronização agendada .. RLS: só os escopos `/admin` e `sync` (o agendador interno)
  eventos técnicos ........ RLS: só os escopos `/admin` (leitura) e `logs` (o gravador interno)
"""

from sqlalchemy import Connection, text

from api.db.community_security import install_functions
from api.db.community_security import policies as community_policies

APP_ROLE = "followw_app"

_ADMIN = "current_setting('app.scope', true) = 'admin'"
_MATERIAL_SEC = "current_setting('app.scope', true) IN ('admin', 'materials_security')"
_SYNC = "current_setting('app.scope', true) IN ('admin', 'sync')"
_NETWORK = "current_setting('app.scope', true) IN ('admin', 'network_guard')"
_LOGS = "current_setting('app.scope', true) IN ('admin', 'logs')"
_SEAT = "current_setting('app.scope', true) IN ('admin', 'seat_monitor')"
_RATE = "current_setting('app.scope', true) IN ('admin', 'rate_limit')"
_CATALOG = (
    "units",
    "courses",
    "curricula",
    "curriculum_components",
    "curriculum_equivalences",
    "professors",
    "subjects",
    "restaurant_menus",
)
_NOTIFY_TEXTS = (
    "current_setting('app.scope', true) = 'notify'"
    " AND key IN ('notify_config', 'notify_state')"
)
_TICKET_PROOF = (
    "secret_hash = current_setting('app.ticket_hash', true)"
    " OR recovery_hash = current_setting('app.recovery_hash', true)"
)
_TICKET_EXISTS = "EXISTS (SELECT 1 FROM tickets t WHERE t.id = {table}.ticket_id)"

# (tabela, comando, USING, WITH CHECK)
_POLICIES: list[tuple[str, str, str | None, str | None]] = [
    *(
        (table, command, using, check)
        for table in _CATALOG
        for command, using, check in (
            ("SELECT", "true", None),
            ("INSERT", None, "true"),
            ("UPDATE", "true", "true"),
        )
    ),
    ("classroom_professors", "ALL", "true", "true"),
    ("lessons", "ALL", "true", "true"),
    # a coleta troca estas duas por inteiro; fora dela ninguém apaga
    ("curriculum_components", "DELETE", _SYNC, None),
    ("curriculum_equivalences", "DELETE", _SYNC, None),
    ("schema_updates", "SELECT", _ADMIN, None),
    ("rate_windows", "ALL", _RATE, _RATE),
    (
        "demo_records",
        "ALL",
        "current_setting('app.scope', true) IN ('demo', 'admin')",
        "current_setting('app.scope', true) IN ('demo', 'admin')",
    ),
    ("classrooms", "SELECT", "true", None),
    ("classrooms", "INSERT", None, "true"),
    ("classrooms", "UPDATE", "true", "true"),
    (
        "classrooms",
        "DELETE",
        "current_setting('app.scope', true) = 'demo' AND EXISTS (SELECT 1 FROM demo_records d WHERE d.kind = 'classroom' AND d.record_id = classrooms.id)",
        None,
    ),
    (
        "community_upload_budgets",
        "ALL",
        "current_setting('app.scope', true) = 'upload_budget'",
        "current_setting('app.scope', true) = 'upload_budget'",
    ),
    (
        "community_permission_uses",
        "ALL",
        "current_setting('app.scope', true) = 'community_write'",
        "current_setting('app.scope', true) = 'community_write'",
    ),
    # O middleware lê os bloqueios antes de qualquer contexto; só ele e o painel escrevem.
    ("network_bans", "SELECT", "true", None),
    ("network_bans", "INSERT", None, _NETWORK),
    ("network_bans", "UPDATE", _NETWORK, _NETWORK),
    ("network_bans", "DELETE", _NETWORK, None),
    ("app_events", "ALL", _LOGS, _LOGS),
    ("sync_state", "ALL", _SYNC, _SYNC),
    ("sync_runs", "ALL", _SYNC, _SYNC),
    *[
        (table, "ALL", _SEAT, _SEAT)
        for table in (
            "seat_boxes",
            "seat_vaults",
            "seat_states",
            "seat_notices",
            "seat_status",
        )
    ],
    ("admin_accounts", "ALL", _ADMIN, _ADMIN),
    ("admin_sessions", "ALL", _ADMIN, _ADMIN),
    ("moderation_reviews", "ALL", _ADMIN, _ADMIN),
    ("admin_log", "SELECT", _ADMIN, None),
    ("admin_log", "INSERT", None, _ADMIN),
    ("material_rejections", "SELECT", _ADMIN, None),
    ("material_rejections", "INSERT", None, _MATERIAL_SEC),
    ("material_rejections", "DELETE", _ADMIN, None),
    ("system_flags", "SELECT", "true", None),
    ("system_flags", "INSERT", None, _ADMIN),
    ("system_flags", "UPDATE", _ADMIN, _ADMIN),
    ("system_flags", "DELETE", _ADMIN, None),
    ("system_texts", "SELECT", "true", None),
    ("system_texts", "INSERT", None, f"{_ADMIN} OR ({_NOTIFY_TEXTS})"),
    (
        "system_texts",
        "UPDATE",
        f"{_ADMIN} OR ({_NOTIFY_TEXTS})",
        f"{_ADMIN} OR ({_NOTIFY_TEXTS})",
    ),
    ("system_texts", "DELETE", _ADMIN, None),
    (
        "tickets",
        "SELECT",
        f"{_ADMIN} OR {_TICKET_PROOF}",
        None,
    ),
    ("tickets", "INSERT", None, "current_setting('app.scope', true) = 'ticket_create'"),
    (
        "tickets",
        "UPDATE",
        f"{_ADMIN} OR {_TICKET_PROOF}",
        f"{_ADMIN} OR {_TICKET_PROOF}",
    ),
    ("tickets", "DELETE", _ADMIN, None),
    (
        "ticket_messages",
        "SELECT",
        f"{_TICKET_EXISTS.format(table='ticket_messages')} AND ({_ADMIN} OR sender <> 'note')",
        None,
    ),
    (
        "ticket_messages",
        "INSERT",
        None,
        f"{_TICKET_EXISTS.format(table='ticket_messages')} AND ({_ADMIN} OR sender = 'student')",
    ),
]
_POLICIES += community_policies()
GUARDED = tuple(dict.fromkeys(table for table, *_ in _POLICIES))
# a aplicação só acrescenta nestas (auditoria e mensagens não se reescrevem)
APPEND_ONLY = ("admin_log", "ticket_messages")
# Catálogo institucional: a API cria e atualiza (sincroniza o que o aluno abre), mas nunca apaga.
NO_DELETE = (
    "units",
    "courses",
    "curricula",
    "professors",
    "restaurant_menus",
    "subjects",
)


# nenhum caminho da aplicação reescreve estas
NO_UPDATE = ("active_users", "lost_photos", "material_rejections")


def role_problems(connection: Connection, role: str) -> list[str]:
    """Atributos que fariam o PostgreSQL ignorar as políticas ou ampliar o alcance do papel."""
    row = connection.execute(
        text(
            "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication "
            "FROM pg_roles WHERE rolname = :role"
        ),
        {"role": role},
    ).one()
    return [name.removeprefix("rol") for name, on in row._mapping.items() if on]


def secure(
    connection: Connection, password: str | None = None, *, role: str = APP_ROLE
) -> None:
    """Idempotente; roda dentro da transação de `create_schema`, com a conta de manutenção."""
    import re

    if not re.fullmatch(r"followw_(?:app|test_app|(?:e2e|load)_[a-f0-9]{12})", role):
        raise ValueError("Papel de banco inválido")
    exists = connection.execute(
        text("SELECT 1 FROM pg_roles WHERE rolname = :role"), {"role": role}
    ).first()
    if not exists:
        connection.execute(
            text(
                f"CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT"
            )
        )
    # um papel que já existia pode ter sido alterado à mão: com isto o RLS não valeria
    if problems := role_problems(connection, role):
        raise ValueError(
            f"Papel de banco com poderes demais ({', '.join(problems)}): {role}"
        )
    if password:
        literal = connection.execute(
            text("SELECT quote_literal(:p)"), {"p": password}
        ).scalar_one()
        connection.execute(text(f"ALTER ROLE {role} LOGIN PASSWORD {literal}"))
    # As tabelas vêm antes de qualquer permissão: a limpeza automática do PostgreSQL segura a tabela
    # e espera por quem mudou a permissão dela. Na ordem contrária, um esperava o outro.
    connection.execute(
        text(f"LOCK TABLE {', '.join(GUARDED)} IN ACCESS EXCLUSIVE MODE")
    )
    connection.execute(
        text(
            "DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO "
            + role
            + "', current_database()); END $$"
        )
    )
    # sem tabelas temporárias: elas poderiam se passar pelas reais dentro de uma função
    connection.execute(
        text(
            "DO $$ BEGIN EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', "
            "current_database()); END $$"
        )
    )
    connection.execute(text(f"GRANT USAGE ON SCHEMA public TO {role}"))
    connection.execute(
        text(
            f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}"
        )
    )
    connection.execute(
        text(f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}")
    )
    for table in APPEND_ONLY:
        connection.execute(text(f"REVOKE UPDATE, DELETE ON {table} FROM {role}"))
    connection.execute(
        text(f"REVOKE INSERT, UPDATE, DELETE ON schema_updates FROM {role}")
    )
    for table in NO_DELETE:
        connection.execute(text(f"REVOKE DELETE ON {table} FROM {role}"))
    for table in NO_UPDATE:
        connection.execute(text(f"REVOKE UPDATE ON {table} FROM {role}"))
    # Uma política que saiu da lista continuaria valendo depois de atualizar: recomeça do zero.
    stale = connection.execute(
        text(
            "SELECT tablename, policyname FROM pg_policies "
            "WHERE schemaname = 'public' AND tablename = ANY(:tables)"
        ),
        {"tables": list(GUARDED)},
    ).all()
    quote = connection.dialect.identifier_preparer.quote
    for table, name in stale:
        connection.execute(text(f"DROP POLICY {quote(name)} ON public.{quote(table)}"))
    for table in GUARDED:
        connection.execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
        connection.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
    for table, command, using, check in _POLICIES:
        name = f"{table}_{command.lower()}"
        clauses = f"FOR {command} TO {role}"
        if using:
            clauses += f" USING ({using})"
        if check:
            clauses += f" WITH CHECK ({check})"
        connection.execute(text(f"CREATE POLICY {name} ON {table} {clauses}"))
    install_functions(connection, role)
    # Função estreita: a comunidade só consegue avançar o horário agregado de seis recursos conhecidos.
    connection.execute(
        text("""
        CREATE OR REPLACE FUNCTION public.followw_record_public_activity(resource text)
        RETURNS void LANGUAGE sql SECURITY DEFINER
        SET search_path = pg_catalog, public, pg_temp SET app.scope = 'admin'
        AS $$
            INSERT INTO public.system_texts(key, value, created_at, updated_at)
            SELECT 'activity.' || resource, to_char(date_trunc('hour', now() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"'), now(), now()
            WHERE resource IN ('forum', 'materials', 'reviews', 'groups', 'tutorials', 'reports', 'lost_items')
            ON CONFLICT (key) DO UPDATE SET value=excluded.value, updated_at=now()
            WHERE public.system_texts.value < excluded.value
        $$
    """)
    )
    connection.execute(
        text(
            "REVOKE ALL ON FUNCTION public.followw_record_public_activity(text) FROM PUBLIC"
        )
    )
    connection.execute(
        text(
            f"GRANT EXECUTE ON FUNCTION public.followw_record_public_activity(text) TO {role}"
        )
    )
