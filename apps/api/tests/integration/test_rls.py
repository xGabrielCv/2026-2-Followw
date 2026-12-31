"""Row-Level Security contra o PostgreSQL real, com o papel restrito da aplicação."""

import threading
import time
import uuid

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError

from api.db.security import APPEND_ONLY, GUARDED

APP_ROLE = "followw_test_app"

HASH_A = "a" * 64
HASH_B = "b" * 64
AUTOR_A = "1" * 64
AUTOR_B = "2" * 64


def test_turma_real_nao_pode_ser_apagada_pelo_papel_da_aplicacao(database, postgres):
    from api.db.models import Classroom, Subject

    with database.begin() as session:
        session.add(Subject(code="TST0001", name="Disciplina sintética"))
        classroom = Classroom(subject_code="TST0001", number="01", semester="2026.2")
        session.add(classroom)
        session.flush()
        identifier = classroom.id
    with postgres.begin() as connection:
        as_app(connection)
        result = connection.execute(
            text("DELETE FROM classrooms WHERE id=:id"), {"id": identifier}
        )
        assert result.rowcount == 0


def as_app(connection, **context):
    """Troca para o papel da aplicação e fixa o contexto da transação, como a API faz."""
    connection.execute(text(f"SET LOCAL ROLE {APP_ROLE}"))
    for key, value in context.items():
        connection.execute(
            text("SELECT set_config(:k, :v, true)"), {"k": f"app.{key}", "v": value}
        )


def scalar(connection, sql, **params):
    return connection.execute(text(sql), params).scalar_one()


@pytest.fixture
def tickets(database, postgres):
    """Dois chamados (um com nota interna), inseridos pela conta de manutenção."""
    ids = {}
    with postgres.begin() as connection:
        for name, secret, author in (("a", HASH_A, AUTOR_A), ("b", HASH_B, AUTOR_B)):
            ids[name] = connection.execute(
                text(
                    "INSERT INTO tickets (id, secret_hash, recovery_hash, author_key, category, title, status, priority, message_count) "
                    "VALUES (gen_random_uuid(), :s, :r, :a, 'bug', 'v2:x', 'open', 'normal', 1) RETURNING id"
                ),
                {"s": secret, "r": name * 64, "a": author},
            ).scalar_one()
            for sender in ("student", "note"):
                connection.execute(
                    text(
                        "INSERT INTO ticket_messages (id, ticket_id, sender, body) VALUES (gen_random_uuid(), :t, :s, 'v2:x')"
                    ),
                    {"t": ids[name], "s": sender},
                )
    return ids


def test_papel_da_aplicacao_nao_pode_contornar_as_politicas(postgres):
    with postgres.begin() as connection:
        role = connection.execute(
            text(
                "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin FROM pg_roles WHERE rolname=:r"
            ),
            {"r": APP_ROLE},
        ).one()
    assert (role.rolsuper, role.rolbypassrls, role.rolcreaterole, role.rolcreatedb) == (
        False,
        False,
        False,
        False,
    )


def test_rls_esta_ativa_e_forcada_em_todas_as_tabelas_protegidas(postgres):
    with postgres.begin() as connection:
        rows = connection.execute(
            text(
                "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class "
                "WHERE relnamespace='public'::regnamespace AND relkind IN ('r', 'p')"
            ),
        ).all()
    assert {row.relname for row in rows} == set(GUARDED)
    assert all(row.relrowsecurity and row.relforcerowsecurity for row in rows)
    assert {
        "tickets",
        "ticket_messages",
        "admin_accounts",
        "admin_sessions",
        "admin_log",
    } <= set(GUARDED)


def test_aplicacao_nao_cria_nem_altera_tabelas(postgres):
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(text("CREATE TABLE intrusa (id int)"))
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(text("ALTER TABLE tickets DISABLE ROW LEVEL SECURITY"))


def test_sem_contexto_nenhum_chamado_aparece(postgres, tickets):
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM tickets") == 0
        assert scalar(connection, "SELECT count(*) FROM ticket_messages") == 0


def test_posse_da_chave_mostra_so_o_proprio_chamado_e_esconde_notas(postgres, tickets):
    with postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        assert connection.execute(text("SELECT id FROM tickets")).scalars().all() == [
            tickets["a"]
        ]
        assert scalar(connection, "SELECT count(*) FROM ticket_messages") == 1
        assert (
            scalar(
                connection, "SELECT count(*) FROM ticket_messages WHERE sender='note'"
            )
            == 0
        )
    with postgres.begin() as connection:
        as_app(connection, ticket_hash="0" * 64)
        assert scalar(connection, "SELECT count(*) FROM tickets") == 0


def test_chave_de_um_chamado_nao_edita_o_de_outro(postgres, tickets):
    with postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        result = connection.execute(
            text("UPDATE tickets SET status='closed' WHERE id=:id"),
            {"id": tickets["b"]},
        )
        assert result.rowcount == 0
        assert (
            connection.execute(text("UPDATE tickets SET status='closed'")).rowcount == 1
        )


def test_aluno_nao_escreve_nota_interna_nem_mensagem_em_chamado_alheio(
    postgres, tickets
):
    insert = "INSERT INTO ticket_messages (id, ticket_id, sender, body) VALUES (gen_random_uuid(), :t, :s, 'v2:y')"
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        connection.execute(text(insert), {"t": tickets["a"], "s": "note"})
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        connection.execute(text(insert), {"t": tickets["b"], "s": "student"})
    with postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        connection.execute(text(insert), {"t": tickets["a"], "s": "student"})


def test_atendimento_ve_tudo_mas_so_no_escopo_admin(postgres, tickets):
    with postgres.begin() as connection:
        as_app(connection, scope="admin")
        assert scalar(connection, "SELECT count(*) FROM tickets") == 2
        assert (
            scalar(
                connection, "SELECT count(*) FROM ticket_messages WHERE sender='note'"
            )
            == 2
        )
    with postgres.begin() as connection:
        as_app(connection, scope="public")
        assert scalar(connection, "SELECT count(*) FROM tickets") == 0


def test_so_cria_chamado_no_escopo_de_criacao(postgres, database):
    insert = (
        "INSERT INTO tickets (id, secret_hash, category, title, status, priority, message_count) "
        "VALUES (gen_random_uuid(), :s, 'bug', 'v2:x', 'open', 'normal', 1)"
    )
    for context in ({}, {"scope": "public"}, {"ticket_hash": HASH_A}):
        with pytest.raises(DBAPIError), postgres.begin() as connection:
            as_app(connection, **context)
            connection.execute(text(insert), {"s": HASH_A})
    with postgres.begin() as connection:
        as_app(connection, scope="ticket_create", ticket_hash=HASH_A)
        connection.execute(text(insert), {"s": HASH_A})
        # o chamado recém-criado só se enxerga pela própria chave
        assert scalar(connection, "SELECT count(*) FROM tickets") == 1


def test_recuperacao_exige_o_hash_do_codigo(postgres, tickets):
    with postgres.begin() as connection:
        as_app(connection, recovery_hash="a" * 64)
        assert scalar(connection, "SELECT count(*) FROM tickets") == 1
        connection.execute(text("UPDATE tickets SET secret_hash=:n"), {"n": "c" * 64})
    with postgres.begin() as connection:
        as_app(connection, ticket_hash="c" * 64)
        assert scalar(connection, "SELECT count(*) FROM tickets") == 1


def make_admin(postgres):
    with postgres.begin() as connection:
        return connection.execute(
            text(
                "INSERT INTO admin_accounts (id, username, password_hash, role, enabled, session_version, totp_confirmed, last_totp_counter, recovery_hashes, failed_attempts) "
                "VALUES (gen_random_uuid(), 'rls-teste', 'x', 'moderator', true, 1, false, -1, '[]', 0) RETURNING id"
            )
        ).scalar_one()


@pytest.mark.parametrize("table", ["admin_accounts", "admin_sessions", "admin_log"])
def test_tabelas_administrativas_so_existem_no_escopo_admin(postgres, database, table):
    account = make_admin(postgres)
    with postgres.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO admin_sessions (id, account_id, token_hash, session_version, expires_at, revoked) "
                "VALUES (gen_random_uuid(), :a, 'h', 1, now() + interval '1 hour', false)"
            ),
            {"a": account},
        )
        connection.execute(
            text("INSERT INTO admin_log (id, action) VALUES (gen_random_uuid(), 'x')")
        )
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, f"SELECT count(*) FROM {table}") == 0
    with postgres.begin() as connection:
        as_app(connection, ticket_hash=HASH_A)
        assert scalar(connection, f"SELECT count(*) FROM {table}") == 0
    with postgres.begin() as connection:
        as_app(connection, scope="admin")
        assert scalar(connection, f"SELECT count(*) FROM {table}") == 1


def test_log_de_auditoria_so_aceita_insercao(postgres, database):
    with postgres.begin() as connection:
        as_app(connection, scope="admin")
        connection.execute(
            text("INSERT INTO admin_log (id, action) VALUES (gen_random_uuid(), 'ok')")
        )
    for command in (
        "UPDATE admin_log SET action='apagado'",
        "DELETE FROM admin_log",
        "TRUNCATE admin_log",
    ):
        with pytest.raises(DBAPIError), postgres.begin() as connection:
            as_app(connection, scope="admin")
            connection.execute(text(command))
    assert set(APPEND_ONLY) >= {"admin_log", "ticket_messages"}


def test_flags_sao_publicas_para_ler_e_so_admin_escreve(postgres, database):
    insert = "INSERT INTO system_flags (key, enabled) VALUES ('forum', false)"
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(text(insert))
    with postgres.begin() as connection:
        as_app(connection, scope="admin")
        connection.execute(text(insert))
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM system_flags") == 1
        assert (
            connection.execute(text("UPDATE system_flags SET enabled=true")).rowcount
            == 0
        )


def test_catalogo_publico_continua_legivel_e_sem_ddl(postgres, database):
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM units") == 1


def test_contexto_nao_vaza_para_a_proxima_transacao_da_mesma_conexao(postgres, tickets):
    """Uma única conexão física: o contexto termina com a transação (SET LOCAL)."""
    from sqlalchemy import create_engine

    engine = create_engine(
        postgres.url,
        pool_size=1,
        max_overflow=0,
        connect_args={"options": f"-c role={APP_ROLE}"},
    )
    try:
        with engine.begin() as connection:
            connection.execute(text("SELECT set_config('app.scope', 'admin', true)"))
            assert scalar(connection, "SELECT count(*) FROM tickets") == 2
        pid_before = None
        with engine.begin() as connection:
            pid_before = scalar(connection, "SELECT pg_backend_pid()")
            assert scalar(connection, "SELECT count(*) FROM tickets") == 0
            assert (
                scalar(
                    connection,
                    "SELECT coalesce(current_setting('app.scope', true), '')",
                )
                == ""
            )
        with engine.begin() as connection:
            assert scalar(connection, "SELECT pg_backend_pid()") == pid_before
    finally:
        engine.dispose()


def test_transacao_cancelada_tambem_descarta_o_contexto(postgres, tickets):
    with pytest.raises(RuntimeError), postgres.begin() as connection:
        as_app(connection, scope="admin")
        assert scalar(connection, "SELECT count(*) FROM tickets") == 2
        raise RuntimeError("falha no meio")
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM tickets") == 0


def test_contexto_so_aceita_chaves_conhecidas():
    from api.db.context import use_context

    with pytest.raises(ValueError), use_context(**{"scope; DROP TABLE tickets": "x"}):
        pass


# ------------------------------------------------------------ pela API, sob o papel restrito


def test_api_nunca_mostra_chamado_de_outro_nem_nota_interna(client):
    mine = client.post(
        "/support/tickets",
        json={
            "category": "bug",
            "title": "Primeiro chamado",
            "credential": "a" * 64,
            "body": "Texto do primeiro chamado.",
        },
    ).json()
    client.headers["X-Followw-Author"] = "c" * 64
    other = client.post(
        "/support/tickets",
        json={
            "category": "bug",
            "title": "Segundo chamado",
            "credential": "b" * 64,
            "body": "Texto do segundo chamado.",
        },
    ).json()
    assert (
        client.get(
            f"/support/tickets/{mine['id']}", headers={"X-Ticket-Key": other["key"]}
        ).status_code
        == 404
    )
    ok = client.get(
        f"/support/tickets/{other['id']}", headers={"X-Ticket-Key": other["key"]}
    )
    assert ok.status_code == 200 and ok.json()["id"] == other["id"]
    assert uuid.UUID(ok.json()["id"]) != uuid.UUID(mine["id"])


def test_injecao_em_texto_fica_inerte_e_a_tabela_continua(client, database):
    veneno = "x'); DROP TABLE tickets; --"
    created = client.post(
        "/support/tickets",
        json={
            "category": "bug",
            "title": veneno + " titulo",
            "credential": "c" * 64,
            "body": veneno + " corpo",
        },
    )
    assert created.status_code == 201
    data = created.json()
    view = client.get(
        f"/support/tickets/{data['id']}", headers={"X-Ticket-Key": data["key"]}
    ).json()
    assert view["title"].startswith("x'); DROP TABLE tickets")
    with database() as session:
        assert session.execute(text("SELECT count(*) FROM tickets")).scalar_one() == 1


@pytest.mark.parametrize(
    "query",
    [
        "status=open;DROP TABLE tickets",
        "category=bug' OR '1'='1",
        "priority=x",
        "page=-1",
        "page_size=100000",
    ],
)
def test_filtros_do_atendimento_sao_listas_fechadas(client, query):
    # sem sessão a rota nem chega ao banco; com filtro inválido o contrato também recusa
    response = client.get(
        "/admin/api/tickets?" + query, headers={"X-Admin-Request": "1"}
    )
    assert response.status_code in {401, 422}


@pytest.mark.parametrize(
    "tabela",
    [
        "units",
        "courses",
        "curricula",
        "professors",
        "restaurant_menus",
        "subjects",
    ],
)
def test_api_nao_apaga_catalogo_institucional(postgres, database, tabela):
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(text(f"DELETE FROM {tabela}"))
    with postgres.begin() as connection:
        as_app(connection)  # ler continua valendo
        scalar(connection, f"SELECT count(*) FROM {tabela}")


def test_so_a_coleta_apaga_componentes_e_equivalencias(postgres, database):
    from api.db.models import Course, Curriculum, CurriculumEquivalence, Subject

    with database.begin() as session:
        session.add(Course(id=1, name="Curso sintético", unit_id=673))
        session.add(Subject(code="TST0001", name="Disciplina sintética"))
        curriculum = Curriculum(
            sigaa_id=1,
            course_id=1,
            code="1/1",
            valid_from="2020.1",
            created_year=2020,
            matrix="1/1",
            active=True,
        )
        session.add(curriculum)
        session.flush()
        session.add(
            CurriculumEquivalence(
                curriculum_id=curriculum.id,
                subject_code="TST0001",
                equivalences=[["TST0002"]],
            )
        )
    delete = "DELETE FROM curriculum_equivalences"
    with postgres.begin() as connection:
        as_app(connection)
        assert connection.execute(text(delete)).rowcount == 0
    with postgres.begin() as connection:
        as_app(connection, scope="sync")
        assert connection.execute(text(delete)).rowcount == 1


def test_cotas_compartilhadas_sao_so_da_api_sem_dado_pessoal(postgres, database):
    with postgres.begin() as connection:
        as_app(connection, scope="rate_limit")
        connection.execute(
            text(
                "INSERT INTO rate_windows (bucket, window_start, count) VALUES ('g:hmac', 1, 1)"
            )
        )
        assert scalar(connection, "SELECT count FROM rate_windows") == 1
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM rate_windows") == 0


def test_conferencias_da_moderacao_e_estado_de_notificacoes_respeitam_rls(
    postgres, database
):
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(
            text(
                "INSERT INTO moderation_reviews (kind, target_id, state, content_hash) "
                "VALUES ('review', gen_random_uuid(), 'approved', 'abc')"
            )
        )
    with postgres.begin() as connection:
        as_app(connection, scope="admin")
        connection.execute(
            text(
                "INSERT INTO moderation_reviews (kind, target_id, state, content_hash) "
                "VALUES ('review', gen_random_uuid(), 'approved', 'abc')"
            )
        )
        assert scalar(connection, "SELECT count(*) FROM moderation_reviews") == 1
    with postgres.begin() as connection:
        as_app(connection)
        assert scalar(connection, "SELECT count(*) FROM moderation_reviews") == 0
    with postgres.begin() as connection:
        as_app(connection, scope="notify")
        connection.execute(
            text(
                "INSERT INTO system_texts (key, value) VALUES ('notify_state', '{}') "
                "ON CONFLICT (key) DO UPDATE SET value = '{}'"
            )
        )
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection, scope="notify")
        connection.execute(
            text("INSERT INTO system_texts (key, value) VALUES ('outra_chave', 'x')")
        )


def test_sincronizacao_do_catalogo_roda_sob_o_papel_restrito(postgres, async_database):
    """A coleta do painel usa o papel da aplicação e troca componentes e equivalências."""
    import asyncio

    from api.db.context import apply_context, use_context
    from api.db.seed.run import seed_database

    async def sincronizar():
        with use_context(scope="sync"):
            async with async_database.begin() as session:
                await apply_context(session)
                await seed_database(session)

    async def rodada():
        await sincronizar()
        # um componente que a matriz não tem mais precisa sair na coleta seguinte
        with postgres.begin() as connection:
            sobra = scalar(
                connection,
                "INSERT INTO curriculum_components (id, curriculum_id, subject_code, period, kind) "
                "SELECT gen_random_uuid(), curriculum_id, subject_code, 99, kind "
                "FROM curriculum_components WHERE kind = 'required' LIMIT 1 RETURNING id",
            )
            equivalencias = scalar(
                connection, "SELECT count(*) FROM curriculum_equivalences"
            )
        await sincronizar()
        return sobra, equivalencias

    sobra, equivalencias = asyncio.run(rodada())

    with postgres.begin() as connection:
        assert (
            scalar(
                connection,
                "SELECT count(*) FROM curriculum_components WHERE id=:id",
                id=sobra,
            )
            == 0
        )
        assert (
            scalar(connection, "SELECT count(*) FROM curriculum_equivalences")
            == equivalencias
            > 0
        )


def test_toda_permissao_do_papel_tem_uma_politica(postgres):
    """Permissão sem política vira recusa silenciosa (zero linhas) ou erro só em produção."""
    with postgres.begin() as connection:
        orphans = connection.execute(
            text(
                "SELECT c.relname, p.priv FROM pg_class c "
                "CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(priv) "
                "WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') "
                "AND has_table_privilege(:role, c.oid, p.priv) AND NOT EXISTS ("
                "SELECT 1 FROM pg_policies q WHERE q.schemaname = 'public' "
                "AND q.tablename = c.relname AND :role = ANY(q.roles) "
                "AND q.cmd IN (p.priv, 'ALL'))"
            ),
            {"role": APP_ROLE},
        ).all()
    assert orphans == []


def test_politica_que_saiu_da_lista_nao_sobrevive_a_atualizacao(postgres):
    from api.db.security import secure

    with postgres.begin() as connection:
        connection.execute(
            text(f"CREATE POLICY sobra ON tickets FOR ALL TO {APP_ROLE} USING (true)")
        )
        secure(connection, role=APP_ROLE)
        names = connection.execute(
            text("SELECT policyname FROM pg_policies WHERE tablename = 'tickets'")
        ).scalars()
        assert "sobra" not in set(names)


def test_limpeza_automatica_do_banco_nao_trava_a_atualizacao(postgres):
    """O `ANALYZE` que o PostgreSQL dispara sozinho segura a tabela e espera pela permissão mudada
    na mesma transação: pedir a tabela só depois disso dava impasse e derrubava a atualização."""
    from api.db.security import secure

    analises = []

    def analisa():
        with postgres.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.execute(text("ANALYZE curriculum_equivalences"))

    def depois_da_permissao(conn, cursor, statement, *_):
        if statement.startswith("GRANT SELECT, INSERT") and not analises:
            analises.append(threading.Thread(target=analisa))
            analises[0].start()
            # passa do `deadlock_timeout` (1 s): daí em diante quem perde é a atualização
            time.sleep(1.5)

    with postgres.begin() as connection:
        event.listen(connection, "after_cursor_execute", depois_da_permissao)
        secure(connection, role=APP_ROLE)
    analises[0].join(timeout=10)
    assert not analises[0].is_alive()


@pytest.mark.parametrize(
    "atributo", ["SUPERUSER", "BYPASSRLS", "CREATEROLE", "CREATEDB"]
)
def test_papel_com_poderes_demais_e_recusado(postgres, atributo):
    from api.db.security import secure

    role = f"followw_e2e_{uuid.uuid4().hex[:12]}"
    # papéis são transacionais: o erro desfaz a criação
    with pytest.raises(ValueError, match="poderes demais"), postgres.begin() as conn:
        conn.execute(text(f"CREATE ROLE {role} NOLOGIN {atributo}"))
        secure(conn, role=role)


@pytest.mark.parametrize(
    "comando",
    [
        "CREATE TEMP TABLE tickets (id int)",
        "CREATE TABLE public.intrusa (id int)",
        "TRUNCATE tickets",
        "ALTER TABLE tickets DISABLE ROW LEVEL SECURITY",
        "CREATE POLICY tudo ON tickets FOR ALL USING (true)",
        "DROP POLICY tickets_select ON tickets",
        "SET ROLE postgres",
        "UPDATE active_users SET day = day",
        "UPDATE lost_photos SET position = position",
        "UPDATE material_rejections SET engine = engine",
    ],
)
def test_papel_da_aplicacao_nao_muda_regras_nem_reescreve(postgres, database, comando):
    with pytest.raises(DBAPIError), postgres.connect() as connection:
        # sessão de verdade como o papel: SET ROLE partiria do superusuário do teste
        connection.execute(text(f"SET SESSION AUTHORIZATION {APP_ROLE}"))
        try:
            connection.execute(text(comando))
        finally:
            connection.invalidate()


def test_com_row_security_desligada_o_papel_recebe_erro_e_nao_os_dados(
    postgres, tickets
):
    with pytest.raises(DBAPIError), postgres.begin() as connection:
        as_app(connection)
        connection.execute(text("SET LOCAL row_security = off"))
        connection.execute(text("SELECT * FROM tickets"))


def test_funcoes_privilegiadas_tem_search_path_fechado(postgres):
    with postgres.begin() as connection:
        rows = connection.execute(
            text(
                "SELECT proname, proconfig, has_function_privilege('public', oid, 'execute') AS aberta "
                "FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef"
            )
        ).all()
    assert rows
    for row in rows:
        path = next(item for item in row.proconfig if item.startswith("search_path="))
        assert path.endswith("pg_temp"), row.proname
        assert not row.aberta, row.proname
