from pathlib import Path
from uuid import uuid4

import pyotp
import pytest
from sqlalchemy import select, text

from api.core.config import settings
from api.modules import admin
from api.modules.admin.models import AdminAccount

HEADERS = {"X-Admin-Request": "1"}
PASSWORD = "senha-administrativa-sintetica"


def test_atualizacao_aditiva_preserva_log_legado_e_e_idempotente(
    database, postgres, schema_turn
):
    from api.crypto import decrypt
    from api.db.main import create_schema

    id_ = uuid4()
    with postgres.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO admin_log(id, action, detail) VALUES (:id, 'legacy', 'Motivo sintético antigo')"
            ),
            {"id": id_},
        )
        create_schema(connection)
        first = connection.execute(
            text("SELECT detail FROM admin_log WHERE id=:id"), {"id": id_}
        ).scalar_one()
        assert first.startswith("v2:")
        assert decrypt(first, "admin.log.detail") == "Motivo sintético antigo"
        create_schema(connection)
        assert (
            connection.execute(
                text("SELECT detail FROM admin_log WHERE id=:id"), {"id": id_}
            ).scalar_one()
            == first
        )


def test_todas_rotas_privilegiadas_recusam_acesso_sem_sessao_mfa(
    client, todas_as_rotas
):
    from api.modules.admin.router import api

    checked = 0
    paths = set()
    for path, route in todas_as_rotas(api):
        paths.add(path)
        for name in route.param_convertors:
            replacement = (
                "post" if name == "kind" else "forum" if name == "key" else str(uuid4())
            )
            path = path.replace("{" + name + "}", replacement)
        for method in route.methods:
            checked += 1
            response = client.request(
                method, "/admin/api" + path, json={}, headers=HEADERS
            )
            assert response.status_code == 401, (method, path, response.text)
    assert checked >= 40
    assert {"/moderation/batch", "/limits", "/operations/live", "/tickets"} <= paths


def enroll(client):
    enrollment = client.get("/admin/api/mfa/enroll")
    assert enrollment.status_code == 200
    secret = enrollment.json()["secret"]
    response = client.post(
        "/admin/api/mfa/confirm",
        json={"code": pyotp.TOTP(secret).now()},
        headers=HEADERS,
    )
    assert response.status_code == 200, response.text
    return secret, response.json()["recovery_codes"]


@pytest.fixture
def owner(client, monkeypatch):
    monkeypatch.setattr(settings, "admin_username", None)
    monkeypatch.setattr(settings, "admin_password_hash", None)
    monkeypatch.setattr("api.modules.admin.auth._client", lambda request: "127.0.0.1")
    response = client.post(
        "/admin/api/setup",
        json={"username": "owner-teste", "password": PASSWORD},
        headers=HEADERS,
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"stage": "enroll"}
    secret, recovery = enroll(client)
    profile = client.get("/admin/api/session").json()["user"]
    return {
        "client": client,
        "secret": secret,
        "recovery": recovery,
        "user": profile,
        "cookies": dict(client.cookies),
    }


def test_senha_e_cadastro_sem_mfa_nao_abrem_rotas_privilegiadas(client, monkeypatch):
    monkeypatch.setattr(settings, "admin_username", None)
    monkeypatch.setattr(settings, "admin_password_hash", None)
    monkeypatch.setattr("api.modules.admin.auth._client", lambda request: "127.0.0.1")
    assert (
        client.post(
            "/admin/api/setup",
            json={"username": "owner-teste", "password": PASSWORD},
            headers=HEADERS,
        ).json()["stage"]
        == "enroll"
    )
    assert client.get("/admin/api/overview").status_code == 401
    assert client.get("/admin/api/accounts").status_code == 401
    assert client.get("/admin/api/mfa/enroll").status_code == 200
    enroll(client)
    assert client.get("/admin/api/overview").status_code == 200
    assert client.get("/admin/api/mfa/enroll").status_code == 401


def test_totp_nao_pode_ser_reutilizado_e_recuperacao_e_uso_unico(owner):
    client = owner["client"]
    code = pyotp.TOTP(owner["secret"]).now()
    assert (
        client.post(
            "/admin/api/login",
            json={"username": "owner-teste", "password": PASSWORD},
            headers=HEADERS,
        ).json()["stage"]
        == "verify"
    )
    assert client.get("/admin/api/overview").status_code == 401
    assert (
        client.post(
            "/admin/api/mfa/verify", json={"code": code}, headers=HEADERS
        ).status_code
        == 401
    )
    recovery = owner["recovery"][0]
    assert (
        client.post(
            "/admin/api/mfa/verify", json={"code": recovery}, headers=HEADERS
        ).status_code
        == 200
    )
    assert client.get("/admin/api/overview").status_code == 200
    client.post(
        "/admin/api/login",
        json={"username": "owner-teste", "password": PASSWORD},
        headers=HEADERS,
    )
    assert (
        client.post(
            "/admin/api/mfa/verify", json={"code": recovery}, headers=HEADERS
        ).status_code
        == 401
    )


def test_totp_fica_cifrado_e_codigos_de_recuperacao_nunca_ficam_em_texto(
    owner, database
):
    with database() as session:
        row = session.execute(
            text(
                "SELECT totp_secret, recovery_hashes, password_hash FROM admin_accounts"
            )
        ).one()
    assert row.totp_secret.startswith("v2:")
    assert owner["secret"] not in row.totp_secret
    assert not any(code in str(row) for code in owner["recovery"])
    assert row.password_hash.startswith("$argon2id$")
    assert PASSWORD not in str(row)


@pytest.fixture
def roles(owner):
    client = owner["client"]
    result = {"owner": owner["cookies"]}
    users = {"owner": owner["user"]}
    for role in ["administrator", "moderator"]:
        client.cookies.clear()
        client.cookies.update(owner["cookies"])
        created = client.post(
            "/admin/api/accounts",
            json={"username": f"{role}-teste", "password": PASSWORD, "role": role},
            headers=HEADERS,
        )
        assert created.status_code == 201, created.text
        users[role] = created.json()
        client.cookies.clear()
        assert (
            client.post(
                "/admin/api/login",
                json={"username": f"{role}-teste", "password": PASSWORD},
                headers=HEADERS,
            ).status_code
            == 200
        )
        enroll(client)
        result[role] = dict(client.cookies)
    return client, result, users


@pytest.mark.parametrize("role", ["moderator", "administrator", "owner"])
def test_matriz_de_permissoes_e_verificada_diretamente_nos_endpoints(roles, role):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies[role])
    operations = [
        ("GET", "/overview", None, {"administrator", "owner"}),
        ("GET", "/series", None, {"administrator", "owner"}),
        ("GET", "/breakdown", None, {"administrator", "owner"}),
        ("GET", "/log", None, {"administrator", "owner"}),
        ("GET", "/accounts", None, {"administrator", "owner"}),
        ("GET", "/content/post", None, {"moderator", "administrator", "owner"}),
        ("GET", "/reports", None, {"moderator", "administrator", "owner"}),
        ("GET", "/tutorials", None, {"moderator", "administrator", "owner"}),
        ("GET", "/moderation/summary", None, {"moderator", "administrator", "owner"}),
        ("GET", "/flags", None, {"administrator", "owner"}),
        ("GET", "/wrapped-preview/hours", None, {"administrator", "owner"}),
        ("PUT", "/flags/forum", {"enabled": True}, {"administrator", "owner"}),
        (
            "PUT",
            "/flags/wrapped_card_streak",
            {"enabled": True},
            {"administrator", "owner"},
        ),
        ("PUT", "/menu/grupos", {"visible": True}, {"administrator", "owner"}),
        ("PUT", "/texts/monitor_url", {"value": ""}, {"administrator", "owner"}),
        ("POST", "/maintenance", {}, {"owner"}),
    ]
    for method, path, body, permitted in operations:
        response = client.request(
            method, "/admin/api" + path, json=body, headers=HEADERS
        )
        assert response.status_code == (200 if role in permitted else 403), (
            role,
            path,
            response.text,
        )


def test_administrador_so_gerencia_moderadores_e_owner_e_protegido(roles):
    client, cookies, users = roles
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    for role in ["administrator", "owner"]:
        assert (
            client.post(
                "/admin/api/accounts",
                json={"username": "escalada-teste", "password": PASSWORD, "role": role},
                headers=HEADERS,
            ).status_code
            == 403
        )
    for role in ["administrator", "owner"]:
        assert (
            client.patch(
                f"/admin/api/accounts/{users[role]['id']}",
                json={"enabled": False},
                headers=HEADERS,
            ).status_code
            == 403
        )
    moderator = users["moderator"]["id"]
    assert (
        client.patch(
            f"/admin/api/accounts/{moderator}",
            json={"role": "administrator"},
            headers=HEADERS,
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/admin/api/accounts/{moderator}", json={"enabled": False}, headers=HEADERS
        ).status_code
        == 200
    )
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert client.get("/admin/api/reports").status_code == 401
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    assert (
        client.delete(
            f"/admin/api/accounts/{users['owner']['id']}", headers=HEADERS
        ).status_code
        == 403
    )


def test_logout_revoga_sessao_no_servidor_e_cookie_copiado_nao_volta(owner):
    client = owner["client"]
    stolen = dict(client.cookies)
    assert client.post("/admin/api/logout", headers=HEADERS).status_code == 204
    client.cookies.update(stolen)
    assert client.get("/admin/api/overview").status_code == 401


def test_falhas_mfa_bloqueiam_conta_e_nao_vazam_codigo(owner, caplog):
    client = owner["client"]
    client.post(
        "/admin/api/login",
        json={"username": "owner-teste", "password": PASSWORD},
        headers=HEADERS,
    )
    wrong = next(
        code
        for code in ["000000", "111111", "222222", "333333"]
        if not pyotp.TOTP(owner["secret"]).verify(code, valid_window=1)
    )
    for _ in range(5):
        assert (
            client.post(
                "/admin/api/mfa/verify", json={"code": wrong}, headers=HEADERS
            ).status_code
            == 401
        )
    assert (
        client.post(
            "/admin/api/mfa/verify",
            json={"code": owner["recovery"][0]},
            headers=HEADERS,
        ).status_code
        == 429
    )
    assert wrong not in caplog.text
    assert PASSWORD not in caplog.text


def test_bloqueio_por_codigo_errado_volta_depois_de_vencer(owner, database):
    client = owner["client"]
    client.post(
        "/admin/api/login",
        json={"username": "owner-teste", "password": PASSWORD},
        headers=HEADERS,
    )
    wrong = next(
        code
        for code in ["000000", "111111", "222222", "333333"]
        if not pyotp.TOTP(owner["secret"]).verify(code, valid_window=1)
    )

    def tentar():
        return client.post(
            "/admin/api/mfa/verify", json={"code": wrong}, headers=HEADERS
        ).status_code

    assert [tentar() for _ in range(6)] == [401] * 5 + [429]
    with database() as session:
        session.execute(
            text("UPDATE admin_accounts SET locked_until = now() - interval '1 minute'")
        )
        session.commit()
    assert [tentar() for _ in range(6)] == [401] * 5 + [429]


def test_transferencia_owner_exige_verificacao_reforcada_e_revoga_sessoes(
    roles, owner, database
):
    client, cookies, users = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    target = users["administrator"]["id"]
    assert (
        client.post(
            f"/admin/api/ownership/{target}",
            json={"password": "senha-errada-sintetica", "code": owner["recovery"][0]},
            headers=HEADERS,
        ).status_code
        == 401
    )
    assert (
        client.post(
            f"/admin/api/ownership/{target}",
            json={"password": PASSWORD, "code": owner["recovery"][0]},
            headers=HEADERS,
        ).status_code
        == 204
    )
    assert client.get("/admin/api/overview").status_code == 401
    with database() as session:
        assert session.scalars(
            select(AdminAccount.username).where(AdminAccount.role == "owner")
        ).all() == ["administrator-teste"]


def test_recuperacao_local_invalida_sessoes_fatores_e_codigos_sem_apagar_owner(
    owner, maintenance_database, database
):
    import asyncio

    from api.modules.admin.recovery import configure_owner

    client = owner["client"]
    new_password = "nova-senha-sintetica-do-owner"
    asyncio.run(
        configure_owner(maintenance_database, "owner-teste", new_password, recover=True)
    )
    assert client.get("/admin/api/overview").status_code == 401
    with database() as session:
        account = session.scalar(select(AdminAccount))
        assert account.role == "owner" and not account.totp_confirmed
        assert account.totp_secret is None and not account.recovery_hashes
    response = client.post(
        "/admin/api/login",
        json={"username": "owner-teste", "password": new_password},
        headers=HEADERS,
    )
    assert response.json() == {"stage": "enroll"}
    enrollment = client.get("/admin/api/mfa/enroll").json()
    assert enrollment["secret"] != owner["secret"]
    assert (
        client.post(
            "/admin/api/mfa/confirm",
            json={"code": owner["recovery"][0]},
            headers=HEADERS,
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/admin/api/mfa/confirm",
            json={"code": pyotp.TOTP(enrollment["secret"]).now()},
            headers=HEADERS,
        ).status_code
        == 200
    )


def test_calendario_alerta_e_bandeira_respeitam_rbac_e_refletem_no_public_config(roles):
    client, cookies, _ = roles

    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert client.get("/admin/api/calendar").status_code == 403
    assert client.get("/admin/api/alert").status_code == 403
    assert (
        client.put(
            "/admin/api/flags/current_plan", json={"enabled": True}, headers=HEADERS
        ).status_code
        == 403
    )

    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    assert (
        client.put(
            "/admin/api/flags/current_plan", json={"enabled": True}, headers=HEADERS
        ).status_code
        == 200
    )

    semestre_custom = {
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
    assert (
        client.put(
            "/admin/api/calendar",
            json={"semesters": semestre_custom},
            headers=HEADERS,
        ).status_code
        == 200
    )
    alerta_res = client.put(
        "/admin/api/alert",
        json={
            "enabled": True,
            "always_on": False,
            "target_semester": "auto",
            "preset": "first_day",
            "title": "Avalie o semestre",
            "message": "Mensagem personalizada de início do semestre.",
            "mid_semester_enabled": True,
            "mid_semester_every_n": 3,
            "mid_semester_title": "Metade",
            "mid_semester_message": "Hora de avaliar seus docentes.",
            "last_day_enabled": True,
            "last_day_title": "Último dia do semestre",
            "last_day_message": "Avalie hoje no último dia.",
            "post_semester_enabled": True,
            "post_semester_title": "Semestre encerrado",
            "post_semester_message": "Avalie o último semestre.",
            "first_day_enabled": True,
            "first_day_title": "Semestre anterior",
            "first_day_message": "Avalie o semestre anterior.",
            "trigger_id": "t1",
            "triggered_at": None,
        },
        headers=HEADERS,
    )
    assert alerta_res.status_code == 200

    disparo = client.post(
        "/admin/api/alert/trigger",
        json={"title": "Avalie o semestre"},
        headers=HEADERS,
    )
    assert disparo.status_code == 200
    novo_id = disparo.json()["trigger_id"]
    assert novo_id != "t1"
    assert disparo.json()["triggered_at"] is not None

    publico = client.get("/public/config")
    assert publico.status_code == 200
    dados = publico.json()
    assert dados["flags"]["current_plan"] is True
    assert "2030.1" in dados["calendar"]
    assert dados["alert"]["trigger_id"] == novo_id

    overview = client.get("/admin/api/overview", headers=HEADERS)
    assert overview.status_code == 200
    assert "yara-x" in overview.json()["scanner_engines"]

    recusas = client.get("/admin/api/materials/rejections", headers=HEADERS)
    assert recusas.status_code == 200
    assert recusas.json()["total"] == 0

    # Administrador não apaga histórico de recusas de segurança; só Owner.
    negado = client.delete("/admin/api/materials/rejections", headers=HEADERS)
    assert negado.status_code == 403
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    limpeza = client.delete("/admin/api/materials/rejections", headers=HEADERS)
    assert limpeza.status_code == 200
    assert limpeza.json()["deleted"] == 0


def test_seguranca_redos_ipv6_no_store_e_ip_remoto(client):
    import time

    from fastapi import HTTPException
    from starlette.requests import Request

    from api.modules.admin.network import _safe_redirect
    from api.modules.admin.remote import from_another_device
    from api.modules.community.personal_data import _EMAIL_WRITTEN
    from api.modules.community.spam import SpamRules, analyze

    t0 = time.perf_counter()
    assert _EMAIL_WRITTEN.search("a@" + "b." * 10000 + "z") is None
    assert (time.perf_counter() - t0) < 0.05

    verdict = analyze(SpamRules(), "veja http://[teste e www.[ruim")
    assert verdict.level in {"baixo", "medio", "alto"}

    try:
        _safe_redirect("https://[invalido/lista.txt")
        raise AssertionError("deveria levantar HTTPException 502")
    except HTTPException as exc:
        assert exc.status_code == 502

    req = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/admin",
            "headers": [],
            "client": ("192.168.1.25", 12345),
        }
    )
    assert from_another_device(req) is True

    link_resp = client.get("/auth/sigaa/link")
    assert link_resp.status_code == 200
    assert "no-store" in link_resp.headers.get("cache-control", "")


async def test_relatorio_notify_watch_le_contagens_sob_rls(database, async_database):
    from datetime import date
    from uuid import uuid4

    from api import notify_watch
    from api.db.main import Database
    from api.db.models import Report

    with database.begin() as session:
        session.add(
            Report(
                target_type="post",
                target_id=uuid4(),
                reason="spam",
                status="pending",
            )
        )
    ctx = await notify_watch.build_report_context(
        Database(async_database),
        date.today(),
        weekly=False,
        cfg=notify_watch.NotifyConfig(),
    )
    assert ctx["pending"] >= 1


def test_salvar_formulario_antigo_nao_desfaz_campanha_nova_e_publico_reflete_desativacao(
    owner,
):
    client = owner["client"]
    stale = client.get("/admin/api/alert").json()["config"]
    first = client.post(
        "/admin/api/alert/trigger", json={"title": "Campanha nova"}, headers=HEADERS
    ).json()
    version = client.get("/public/config/version").json()["parts"]["config"]
    stale.update(enabled=False, always_on=True)
    saved = client.put("/admin/api/alert", json=stale, headers=HEADERS)
    assert saved.status_code == 200
    assert saved.json()["trigger_id"] == first["trigger_id"]
    assert saved.json()["triggered_at"] == first["triggered_at"]
    public = client.get("/public/config").json()["alert"]
    assert public["enabled"] is False
    assert public["trigger_id"] == first["trigger_id"]
    assert client.get("/public/config/version").json()["parts"]["config"] != version
    second = client.post("/admin/api/alert/trigger", json={}, headers=HEADERS).json()
    assert second["enabled"] is True
    assert second["trigger_id"] != first["trigger_id"]


def test_alerta_recusa_textos_vazios_longos_e_cadencia_invalida(owner):
    client = owner["client"]
    for body in ({"title": " "}, {"title": "a" * 121}, {"message": "a" * 601}):
        assert (
            client.post(
                "/admin/api/alert/trigger", json=body, headers=HEADERS
            ).status_code
            == 422
        )
    for count in (0, 21):
        assert (
            client.put(
                "/admin/api/alert",
                json={"mid_semester_every_n": count},
                headers=HEADERS,
            ).status_code
            == 422
        )
    assert (
        client.put(
            "/admin/api/alert", json={"title": "   "}, headers=HEADERS
        ).status_code
        == 422
    )


def test_leitura_administrativa_continua_ativa_apos_15_min_mas_escrita_sensivel_exige_step_up_mfa(
    owner, database
):
    from datetime import UTC, datetime, timedelta

    from api.modules.admin.models import AdminSession

    client = owner["client"]
    antigo = datetime.now(UTC) - timedelta(minutes=20)
    with database.begin() as session:
        ativa = session.scalar(select(AdminSession))
        ativa.created_at = antigo
        ativa.updated_at = antigo

    for path in (
        "/admin/api/accounts",
        "/admin/api/limits",
        "/admin/api/alert",
        "/admin/api/calendar",
        "/admin/api/database",
    ):
        assert client.get(path, headers=HEADERS).status_code == 200, path

    recusada = client.put(
        "/admin/api/flags/forum", json={"enabled": False}, headers=HEADERS
    )
    assert recusada.status_code == 403
    assert recusada.headers.get("X-Admin-Step-Up") == "mfa"
    assert client.get("/admin/database/").status_code == 403

    revalidado = client.post(
        "/admin/api/self/mfa-check",
        json={"code": owner["recovery"][1]},
        headers=HEADERS,
    )
    assert revalidado.status_code == 200, revalidado.text
    assert (
        client.put(
            "/admin/api/flags/forum", json={"enabled": True}, headers=HEADERS
        ).status_code
        == 200
    )


def test_sessoes_proprias_listagem_revogacao_individual_e_troca_de_senha(owner):
    client = owner["client"]
    primeira = dict(client.cookies)

    client.cookies.clear()
    assert (
        client.post(
            "/admin/api/login",
            json={"username": "owner-teste", "password": PASSWORD},
            headers=HEADERS,
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/admin/api/mfa/verify",
            json={"code": owner["recovery"][2]},
            headers=HEADERS,
        ).status_code
        == 200
    )
    segunda = dict(client.cookies)

    sessoes = client.get("/admin/api/self/sessions", headers=HEADERS)
    assert sessoes.status_code == 200
    itens = sessoes.json()
    assert len(itens) == 2
    assert sum(1 for item in itens if item["current"]) == 1
    assert "token" not in str(itens).lower() and "ip" not in str(itens).lower()

    outra_id = next(item["id"] for item in itens if not item["current"])
    assert (
        client.delete(
            f"/admin/api/self/sessions/{outra_id}", headers=HEADERS
        ).status_code
        == 204
    )

    client.cookies.clear()
    client.cookies.update(primeira)
    assert client.get("/admin/api/overview", headers=HEADERS).status_code == 401

    client.cookies.clear()
    client.cookies.update(segunda)
    assert client.get("/admin/api/overview", headers=HEADERS).status_code == 200

    nova_senha = "nova-senha-forte-sintetica-admin"
    troca = client.post(
        "/admin/api/self/password",
        json={
            "password": PASSWORD,
            "new_password": nova_senha,
            "code": owner["recovery"][3],
        },
        headers=HEADERS,
    )
    assert troca.status_code == 200, troca.text
    assert client.get("/admin/api/overview", headers=HEADERS).status_code == 200

    client.cookies.clear()
    assert (
        client.post(
            "/admin/api/login",
            json={"username": "owner-teste", "password": PASSWORD},
            headers=HEADERS,
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/admin/api/login",
            json={"username": "owner-teste", "password": nova_senha},
            headers=HEADERS,
        ).status_code
        == 200
    )


def test_ativos_do_painel_importam_base_e_preservam_rotas_no_hash(client):
    js = client.get("/admin/assets/dashboard.js").text
    core = client.get("/admin/assets/dashboard-core.js").text
    assert "export const base =" in core
    assert "base," in js or "base }" in js
    assert (
        'el("a", { href:`${base}/materials/${id}/file`, download:"" }, el("button"'
        not in js
    )
    for aba in ("sync", "logs", "demo"):
        assert f"{aba}:" in js or f"'{aba}':" in js or f'"{aba}":' in js


def test_painel_entrega_arquivos_por_um_so_caminho_que_espera_o_safari():
    """O Safari lê o arquivo depois do clique: descartá-lo logo resultava em download vazio."""
    pasta = Path(admin.__file__).parent
    soltos = {
        arquivo.name
        for arquivo in pasta.glob("dashboard*.js")
        if "revokeObjectURL" in arquivo.read_text("utf8")
    }
    assert soltos == {"dashboard-core.js"}
    core = (pasta / "dashboard-core.js").read_text("utf8")
    assert "setTimeout(() => URL.revokeObjectURL(url), 40_000)" in core


def test_todos_os_cartoes_podem_ser_ocultados_e_reordenados_por_secao(roles):
    from api.flags import MENU, MENU_GROUPS

    client, cookies, _ = roles
    payload = {"group": "Comunidade", "keys": list(reversed(MENU_GROUPS["Comunidade"]))}
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert (
        client.put("/admin/api/menu-order", json=payload, headers=HEADERS).status_code
        == 403
    )

    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    assert (
        client.put("/admin/api/menu-order", json=payload, headers=HEADERS).status_code
        == 204
    )
    assert (
        client.put(
            "/admin/api/menu-order",
            json={**payload, "keys": ["contribua"]},
            headers=HEADERS,
        ).status_code
        == 422
    )
    for key in MENU:
        response = client.put(
            f"/admin/api/menu/{key}", json={"visible": False}, headers=HEADERS
        )
        assert response.status_code == 200
    public = client.get("/public/config").json()
    assert not any(public["menu"].values())
    assert public["menu_order"]["Comunidade"] == payload["keys"]
    assert list(public["menu_order"])[:4] == [
        "Planejamento",
        "Comunidade",
        "Ferramentas",
        "Ajuda",
    ]
    assert set().union(*public["menu_order"].values()) == set(MENU)


def test_opcoes_do_planejamento_de_formatura_podem_ser_ocultadas_e_reordenadas(roles):
    from api.flags import MENU, MENU_GROUPS

    client, cookies, _ = roles
    group = "Planejamento de formatura"
    keys = list(MENU_GROUPS[group])
    assert len(keys) == 18 and all(key in MENU for key in keys)
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    assert (
        client.put(
            "/admin/api/menu-order",
            json={"group": group, "keys": list(reversed(keys))},
            headers=HEADERS,
        ).status_code
        == 204
    )
    assert (
        client.put(
            f"/admin/api/menu/{keys[0]}", json={"visible": False}, headers=HEADERS
        ).status_code
        == 200
    )
    public = client.get("/public/config").json()
    assert public["menu_order"][group] == list(reversed(keys))
    assert public["menu"][keys[0]] is False
    assert public["flags"]["compact_cards"] is True


def test_botao_restaura_a_ordem_padrao_dos_cartoes(roles):
    from api.flags import MENU_GROUPS

    client, cookies, _ = roles
    payload = {
        "group": "Planejamento",
        "keys": list(reversed(MENU_GROUPS["Planejamento"])),
    }
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert client.delete("/admin/api/menu-order", headers=HEADERS).status_code == 403

    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    assert (
        client.put("/admin/api/menu-order", json=payload, headers=HEADERS).status_code
        == 204
    )
    assert (
        client.get("/public/config").json()["menu_order"]["Planejamento"]
        == payload["keys"]
    )
    assert client.delete("/admin/api/menu-order", headers=HEADERS).status_code == 204
    # sem nada salvo, vale a ordem do código; repetir não dá erro
    assert client.delete("/admin/api/menu-order", headers=HEADERS).status_code == 204
    public = client.get("/public/config").json()
    assert public["menu_order"]["Planejamento"] == list(MENU_GROUPS["Planejamento"])
    assert public["menu_order"]["Ferramentas"] == [
        "monitor",
        "simulador_pas",
        "comparar_cursos",
        "simulador_ira",
        "automatricula",
    ]
    assert len(MENU_GROUPS["Planejamento"]) == 6


def test_admin_organiza_abas_compativeis_com_menu_layout(roles, database):
    from sqlalchemy import select

    from api.db.models import AdminLog
    from api.flags import MENU_GROUPS

    client, cookies, _ = roles
    groups = {
        "Comunidade": [*MENU_GROUPS["Comunidade"], "simulador"],
        "Planejamento": [k for k in MENU_GROUPS["Planejamento"] if k != "simulador"],
        "Ferramentas": list(reversed(MENU_GROUPS["Ferramentas"])),
        "Ajuda": list(MENU_GROUPS["Ajuda"]),
    }
    visible = {"simulador": True, "simulador_pas": False}

    # Moderador não pode alterar a organização
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert (
        client.put(
            "/admin/api/menu-layout",
            json={"groups": groups, "visible": visible},
            headers=HEADERS,
        ).status_code
        == 403
    )

    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    # Não permite mover aba fora do conjunto compatível
    bad = client.put(
        "/admin/api/menu-layout",
        json={
            "groups": {**groups, "Outra": []},
            "visible": visible,
        },
        headers=HEADERS,
    )
    assert bad.status_code == 422

    ok = client.put(
        "/admin/api/menu-layout",
        json={"groups": groups, "visible": visible},
        headers=HEADERS,
    )
    assert ok.status_code == 204

    public = client.get("/public/config").json()
    assert list(public["menu_order"])[:4] == list(groups)
    assert "simulador" in public["menu_order"]["Comunidade"]
    assert "simulador" not in public["menu_order"]["Planejamento"]
    assert public["menu_order"]["Ferramentas"] == list(
        reversed(MENU_GROUPS["Ferramentas"])
    )
    assert public["menu"]["simulador_pas"] is False

    with database() as session:
        audit = session.scalars(
            select(AdminLog)
            .where(AdminLog.action == "menu.layout")
            .order_by(AdminLog.created_at.desc())
        ).first()
        assert audit is not None

    assert client.delete("/admin/api/menu-layout", headers=HEADERS).status_code == 204
    restored = client.get("/public/config").json()
    assert list(restored["menu_order"])[:4] == [
        "Planejamento",
        "Comunidade",
        "Ferramentas",
        "Ajuda",
    ]
    assert restored["menu"]["simulador_pas"] is True
    assert restored["menu"]["automatricula"] is False
    assert restored["menu_order"]["Planejamento"] == list(MENU_GROUPS["Planejamento"])
    assert restored["menu_order"]["Ferramentas"] == list(MENU_GROUPS["Ferramentas"])


def test_admin_configura_visibilidade_ordem_e_destino_do_mural(roles):
    from api.flags import MENU_GROUPS

    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    keys = list(reversed(MENU_GROUPS["Mural UnB"]))
    assert len(keys) == 81
    assert (
        client.put(
            "/admin/api/menu-order",
            json={"group": "Mural UnB", "keys": keys},
            headers=HEADERS,
        ).status_code
        == 204
    )
    for key in ("mural_unb", "unb_intercambio", "unb_tcc", "unb_ouvidoria"):
        assert (
            client.put(
                f"/admin/api/menu/{key}", json={"visible": False}, headers=HEADERS
            ).status_code
            == 200
        )
    destination = "https://bdm.unb.br/"
    assert (
        client.put(
            "/admin/api/texts/unb_tcc",
            json={"value": destination},
            headers=HEADERS,
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/admin/api/texts/unb_assistencia",
            json={"value": "http://dds.dac.unb.br/"},
            headers=HEADERS,
        ).status_code
        == 422
    )
    client.cookies.clear()
    public = client.get("/public/config").json()
    assert public["menu_order"]["Mural UnB"] == keys
    assert public["menu"]["mural_unb"] is False
    assert public["menu"]["unb_intercambio"] is False
    assert public["menu"]["unb_tcc"] is False
    assert public["menu"]["unb_ouvidoria"] is False
    assert public["unb_links"]["unb_tcc"] == destination
    assert set(public["unb_links"]) == set(keys) - {"unb_canais"}
    assert len(public["unb_link_options"]["unb_matricula"]) == 3
    client.cookies.update(cookies["administrator"])
    alt_url = "https://sigaa.unb.br/sigaa/verTelaLogin.do"
    assert (
        client.put(
            "/admin/api/texts/unb_matricula_sigaa",
            json={"value": alt_url},
            headers=HEADERS,
        ).status_code
        == 200
    )
    updated_options = client.get("/public/config").json()["unb_link_options"][
        "unb_matricula"
    ]
    assert updated_options[1]["url"] == alt_url


def test_destinos_padrao_do_mural_sao_https_unicos_e_sem_credenciais():
    from urllib.parse import urlsplit

    from api.flags import MENU, TEXTS, UNB_EXTRA_LINKS, UNB_LINKS

    assert set(UNB_EXTRA_LINKS) <= set(UNB_LINKS)
    for chave, (_, extras) in UNB_EXTRA_LINKS.items():
        opcoes = [UNB_LINKS[chave][1], *(url for _, _, url in extras)]
        assert len(opcoes) == len(set(opcoes)), chave
    destinos = [url for _, url in UNB_LINKS.values()] + [
        url for _, extras in UNB_EXTRA_LINKS.values() for _, _, url in extras
    ]
    for url in destinos:
        partes = urlsplit(url)
        assert partes.scheme == "https" and partes.hostname, url
        assert partes.username is None and partes.password is None, url
    chaves = [chave for _, extras in UNB_EXTRA_LINKS.values() for chave, _, _ in extras]
    assert len(chaves) == len(set(chaves))
    assert not set(chaves) & (set(MENU) | set(UNB_LINKS))
    assert set(chaves) <= set(TEXTS)


def test_apenas_configurador_publica_canais_com_fonte_da_unb(roles):
    client, cookies, _ = roles
    sample = {
        "name": "Canal de biblioteca",
        "description": "Comunicados",
        "url": "https://t.me/canal_exemplo",
        "source": "https://bce.unb.br/",
    }
    endpoint = "/admin/api/unb-channels"
    client.cookies.clear()
    assert client.put(endpoint, json=[sample], headers=HEADERS).status_code == 401
    client.cookies.update(cookies["moderator"])
    assert client.put(endpoint, json=[sample], headers=HEADERS).status_code == 403
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    assert client.get(endpoint).status_code == 200
    assert (
        client.put(
            endpoint,
            json=[{**sample, "source": "https://unb.br.example.com/"}],
            headers=HEADERS,
        ).status_code
        == 422
    )
    assert (
        client.put(
            endpoint,
            json=[{**sample, "url": "https://user@t.me/canal_exemplo"}],
            headers=HEADERS,
        ).status_code
        == 422
    )
    assert client.put(endpoint, json=[sample], headers=HEADERS).status_code == 204
    assert client.get("/public/config").json()["unb_channels"] == [sample]
    before = client.get("/public/config/version").json()
    assert client.put(endpoint, json=[], headers=HEADERS).status_code == 204
    assert client.get("/public/config").json()["unb_channels"] == []
    assert client.get("/public/config/version").json() != before


def test_canais_oficiais_invalidos_no_banco_retornam_padrao(client, database):
    from api import unb_channels
    from api.db.models import SystemText

    with database.begin() as session:
        session.add(SystemText(key=unb_channels.KEY, value="{json quebrado"))
    res = client.get("/public/config")
    assert res.status_code == 200
    assert len(res.json()["unb_channels"]) == len(unb_channels._DEFAULTS)


def test_cartas_extras_do_wrapped_nascem_desligadas_e_o_painel_liga_uma_a_uma(owner):
    client = owner["client"]
    inicial = client.get("/admin/api/flags", headers=HEADERS)
    assert inicial.status_code == 200, inicial.text
    assert inicial.json()["wrapped"] is True
    extras = {chave for chave in inicial.json() if chave.startswith("wrapped_card_")}
    assert extras >= {
        "wrapped_card_busy_day",
        "wrapped_card_busy_month",
        "wrapped_card_streak",
        "wrapped_card_timeline",
        "wrapped_card_campus_days",
        "wrapped_card_hours",
    }
    assert not any(inicial.json()[chave] for chave in extras)

    ligada = client.put(
        "/admin/api/flags/wrapped_card_streak", json={"enabled": True}, headers=HEADERS
    )
    assert ligada.status_code == 200, ligada.text
    depois = client.get("/admin/api/flags", headers=HEADERS).json()
    assert depois["wrapped_card_streak"] is True
    assert depois["wrapped_card_hours"] is False
    publico = client.get("/public/config").json()["flags"]
    assert publico["wrapped_card_streak"] is True
    assert publico["wrapped_card_timeline"] is False


def test_exemplos_das_cartas_extras_so_abrem_logado_e_com_nome_conhecido(owner):
    client = owner["client"]
    for nome in (
        "busy_day",
        "busy_month",
        "streak",
        "timeline",
        "campus_days",
        "hours",
    ):
        resposta = client.get(f"/admin/api/wrapped-preview/{nome}", headers=HEADERS)
        assert resposta.status_code == 200, nome
        assert resposta.headers["content-type"] == "image/jpeg"
        assert resposta.content[:2] == b"\xff\xd8"
    assert (
        client.get(
            "/admin/api/wrapped-preview/..%2Fdashboard", headers=HEADERS
        ).status_code
        == 404
    )
    assert (
        client.get("/admin/api/wrapped-preview/outro", headers=HEADERS).status_code
        == 422
    )
    client.cookies.clear()
    assert client.get("/admin/api/wrapped-preview/hours").status_code in {401, 403}


def test_cartao_do_wrapped_liga_a_parte_e_nasce_ligado(owner):
    client = owner["client"]
    inicial = client.get("/public/config").json()["flags"]
    # só as cartas extras nascem desligadas
    assert inicial["wrapped_home_card"] is True
    resposta = client.put(
        "/admin/api/flags/wrapped_home_card", json={"enabled": False}, headers=HEADERS
    )
    assert resposta.status_code == 200
    depois = client.get("/public/config").json()["flags"]
    assert depois["wrapped_home_card"] is False
    # desligar o cartão não mexe na chave geral
    assert depois["wrapped"] is True
    client.put(
        "/admin/api/flags/wrapped_home_card", json={"enabled": True}, headers=HEADERS
    )
