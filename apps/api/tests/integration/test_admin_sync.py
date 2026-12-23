"""Painel de sincronização: permissões, validação segura, execução manual e auditoria."""

import importlib.util
import json
import pathlib
import time

import pytest

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles


def como(client, cookies):
    client.cookies.clear()
    client.cookies.update(cookies)


class Fonte:
    def __init__(self):
        self.chamadas = 0

    async def __call__(self, _settings):
        from api.modules.sync.service import Outcome

        self.chamadas += 1
        return Outcome("success", 7, f"resumo-{self.chamadas}")


@pytest.fixture
def agendador(client, monkeypatch, tmp_path):
    from api.db.main import get_sessionmaker
    from api.main import app
    from api.modules.sync import scheduler as modulo
    from api.modules.sync import sources

    monkeypatch.setattr(sources, "MARKER", tmp_path / "update.json")
    monkeypatch.setattr(sources, "TAMBURETEI_META", tmp_path / "tamburetei-meta.json")
    fonte = Fonte()
    sessionmaker = app.dependency_overrides[get_sessionmaker]()
    instancia = modulo.SyncScheduler(
        sessionmaker,
        executors={
            "catalog": fonte,
            "cebraspe": fonte,
            "restaurant": fonte,
            "tamburetei": fonte,
            "transport": fonte,
            "dpo": fonte,
            "equivalences": fonte,
        },
    )
    monkeypatch.setattr(modulo, "_scheduler", instancia)
    return fonte


def esperar(client, fonte, minimo, tentativas=100):
    for _ in range(tentativas):
        dados = client.get("/admin/api/sync", headers=HEADERS).json()
        if fonte.chamadas >= minimo and not any(s["running"] for s in dados["sources"]):
            return dados
        time.sleep(0.05)
    raise AssertionError("a sincronização manual não terminou")


@pytest.mark.parametrize(
    ("cargo", "esperado"),
    [("moderator", 403), ("administrator", 200), ("owner", 200)],
)
def test_visao_exige_operacoes(roles, agendador, cargo, esperado):
    client, cookies, _ = roles
    como(client, cookies[cargo])
    assert client.get("/admin/api/sync", headers=HEADERS).status_code == esperado


def test_sem_sessao_nao_ve_nada(roles, agendador):
    client, _, _ = roles
    client.cookies.clear()
    for caminho in (
        "/admin/api/sync",
        "/admin/api/sync/history",
        "/admin/api/sync/resources",
    ):
        assert client.get(caminho, headers=HEADERS).status_code in {401, 403}
    assert client.post("/admin/api/sync/catalog/run", headers=HEADERS).status_code in {
        401,
        403,
    }


def test_visao_mostra_padroes_e_so_as_fontes_conhecidas(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    dados = client.get("/admin/api/sync", headers=HEADERS).json()
    assert dados["timezone"] == "America/Sao_Paulo"
    assert dados["settings"]["catalog_times"] == ["00:00", "08:00", "16:00"]
    assert dados["settings"]["restaurant_time"] == "06:00"
    assert dados["settings"]["tamburetei_time"] == "00:00"
    assert [s["key"] for s in dados["sources"]] == [
        "catalog",
        "equivalences",
        "restaurant",
        "transport",
        "tamburetei",
        "dpo",
        "cebraspe",
    ]
    assert dados["settings"]["dpo_time"] == "01:00"
    assert dados["history"] == []


def test_admin_sincroniza_circular_com_horario_diario(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    status = client.post("/admin/api/sync/transport/run", headers=HEADERS)
    assert status.status_code == 202
    dados = esperar(client, agendador, 1)
    circular = next(item for item in dados["sources"] if item["key"] == "transport")
    assert circular["scheduled_times"] == ["06:00"]
    assert circular["last_status"] == "success"


def test_execucao_manual_responde_na_hora_e_aparece_no_historico(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    resposta = client.post("/admin/api/sync/catalog/run", headers=HEADERS)
    assert resposta.status_code == 202
    assert resposta.json() == {"status": "started", "source": "catalog"}
    dados = esperar(client, agendador, 1)
    execucao = dados["history"][0]
    assert execucao["trigger"] == "manual" and execucao["status"] == "success"
    assert execucao["records"] == 7 and execucao["changed"] is True
    catalogo = dados["sources"][0]
    assert catalogo["last_success_at"] and catalogo["last_change_at"]
    assert catalogo["records"] == 7


def test_segunda_execucao_manual_logo_depois_e_recusada_por_pausa(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    assert (
        client.post("/admin/api/sync/catalog/run", headers=HEADERS).status_code == 202
    )
    esperar(client, agendador, 1)
    resposta = client.post("/admin/api/sync/catalog/run", headers=HEADERS)
    assert resposta.status_code == 429
    assert agendador.chamadas == 1


@pytest.mark.parametrize("fonte", ["rm", "../etc/passwd", "catalog; ls", "sigaa"])
def test_fonte_desconhecida_e_recusada(roles, agendador, fonte):
    client, cookies, _ = roles
    como(client, cookies["owner"])
    assert client.post(f"/admin/api/sync/{fonte}/run", headers=HEADERS).status_code in {
        404,
        422,
    }
    assert agendador.chamadas == 0


def test_moderador_nao_executa_nem_configura(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["moderator"])
    assert (
        client.post("/admin/api/sync/catalog/run", headers=HEADERS).status_code == 403
    )
    assert (
        client.put("/admin/api/sync/settings", json={}, headers=HEADERS).status_code
        == 403
    )


def test_configuracao_valida_e_auditada(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["owner"])
    corpo = {"catalog_times": ["02:00", "10:30", "18:00"], "restaurant_time": "05:30"}
    resposta = client.put("/admin/api/sync/settings", json=corpo, headers=HEADERS)
    assert resposta.status_code == 200, resposta.text
    dados = client.get("/admin/api/sync", headers=HEADERS).json()
    assert dados["settings"]["catalog_times"] == ["02:00", "10:30", "18:00"]
    assert dados["sources"][0]["scheduled_times"] == ["02:00", "10:30", "18:00"]
    assert dados["sources"][0]["next_run_at"] is not None
    acoes = [
        a["action"]
        for a in client.get("/admin/api/log", headers=HEADERS).json()["items"]
    ]
    assert "sync.settings" in acoes


def test_admin_configura_horario_e_dispara_tamburetei_e_oculta_comparador(
    roles, agendador
):
    client, cookies, _ = roles
    como(client, cookies["owner"])
    atualiza = client.put(
        "/admin/api/sync/settings",
        json={"tamburetei_time": "03:30", "tamburetei_enabled": True},
        headers=HEADERS,
    )
    assert atualiza.status_code == 200, atualiza.text
    visao = client.get("/admin/api/sync", headers=HEADERS).json()
    assert visao["settings"]["tamburetei_time"] == "03:30"
    fonte = next(s for s in visao["sources"] if s["key"] == "tamburetei")
    assert fonte["scheduled_times"] == ["03:30"]

    disparo = client.post("/admin/api/sync/tamburetei/run", headers=HEADERS)
    assert disparo.status_code == 202
    assert disparo.json() == {"status": "started", "source": "tamburetei"}
    esperar(client, agendador, 1)

    ocultar = client.put(
        "/admin/api/menu/comparar_cursos", json={"visible": False}, headers=HEADERS
    )
    assert ocultar.status_code == 200
    assert ocultar.json()["comparar_cursos"] is False
    publico = client.get("/public/config").json()
    assert publico["menu"]["comparar_cursos"] is False


def test_admin_configura_e_dispara_politica_de_compartilhamento_e_reflete_no_config_publico(
    roles, agendador
):
    client, cookies, _ = roles
    como(client, cookies["moderator"])
    assert client.get("/admin/api/sharing-policy", headers=HEADERS).status_code == 403

    como(client, cookies["owner"])
    inicial = client.get("/admin/api/sharing-policy", headers=HEADERS)
    assert inicial.status_code == 200
    assert inicial.json()["config"]["semester_percent"] == 98
    assert inicial.json()["config"]["interval_days"] == 180
    assert inicial.json()["config"]["trigger_id"] is None

    for invalido in (
        {"semester_percent": 49, "interval_days": 180},
        {"semester_percent": 101, "interval_days": 180},
        {"semester_percent": 95, "interval_days": 15},
        {"semester_percent": 95, "interval_days": 400},
    ):
        assert (
            client.put(
                "/admin/api/sharing-policy", json=invalido, headers=HEADERS
            ).status_code
            == 422
        )

    salvo = client.put(
        "/admin/api/sharing-policy",
        json={"semester_percent": 92, "interval_days": 120},
        headers=HEADERS,
    )
    assert salvo.status_code == 200, salvo.text
    assert salvo.json()["semester_percent"] == 92
    assert salvo.json()["interval_days"] == 120

    disparo = client.post("/admin/api/sharing-policy/trigger", headers=HEADERS)
    assert disparo.status_code == 200, disparo.text
    trigger_id = disparo.json()["trigger_id"]
    assert trigger_id and disparo.json()["triggered_at"]

    publico = client.get("/public/config").json()["sharing_policy"]
    assert publico["semester_percent"] == 92
    assert publico["interval_days"] == 120
    assert publico["trigger_id"] == trigger_id

    health = client.get("/admin/api/health", headers=HEADERS).json()
    assert "yara-x" in health["materials_security"]["engines"]
    assert health["materials_security"]["clamav"]["state"] == "disabled"
    protecoes = {p["label"]: p["state"] for p in health["protections"]}
    assert protecoes["Só endereços do Brasil (exigido pela implantação)"] == "warn"
    assert set(protecoes.values()) <= {"ok", "warn", "unknown"}

    acoes = [
        a["action"]
        for a in client.get("/admin/api/log", headers=HEADERS).json()["items"]
    ]
    assert "community.sharing_policy" in acoes
    assert "community.sharing_policy.trigger" in acoes


def test_admin_cadastra_primeiro_e_ultimo_dia_de_aula_e_volta_ao_automatico(
    roles, agendador
):
    client, cookies, _ = roles
    rota = "/admin/api/calendar/dates"
    como(client, cookies["moderator"])
    corpo = {"semester": "2027.1", "start": "2027-03-08", "end": "2027-07-23"}
    assert client.put(rota, json=corpo, headers=HEADERS).status_code == 403

    como(client, cookies["owner"])

    def semestre(nome):
        itens = client.get("/admin/api/calendar", headers=HEADERS).json()["semesters"]
        return next((i for i in itens if i["semester"] == nome), None)

    antes = semestre("2027.1")
    assert antes["source"] != "manual"
    for invalido in (
        {**corpo, "end": "2027-03-01"},
        {**corpo, "start": "2026-03-08"},
        {**corpo, "semester": "2027.3"},
        {**corpo, "semester": "2027.4"},
    ):
        assert client.put(rota, json=invalido, headers=HEADERS).status_code == 422

    assert client.put(rota, json=corpo, headers=HEADERS).status_code == 200
    depois = semestre("2027.1")
    assert (depois["start"], depois["end"]) == ("2027-03-08", "2027-07-23")
    assert depois["source"] == "manual"
    publico = client.get("/public/config").json()["calendar"]["2027.1"]
    assert publico["classes"]["start"] == "2027-03-08"
    assert publico["period"]["end"] >= "2027-07-23"
    assert publico["events"], "cadastrar datas não pode apagar os prazos do semestre"

    # Semestre que o aplicativo ainda não conhece também pode ser cadastrado.
    novo = {"semester": "2031.1", "start": "2031-03-10", "end": "2031-07-12"}
    assert client.put(rota, json=novo, headers=HEADERS).status_code == 200
    assert semestre("2031.1")["source"] == "manual"

    for nome in ("2027.1", "2031.1"):
        assert client.delete(f"{rota}/{nome}", headers=HEADERS).status_code == 200
    assert semestre("2027.1") == antes
    assert semestre("2031.1") is None
    assert client.delete(f"{rota}/2027.1", headers=HEADERS).status_code == 404


@pytest.mark.parametrize(
    "corpo",
    [
        {"catalog_times": ["24:00"]},
        {"catalog_times": ["08:00", "08:20"]},
        {"timeout_seconds": 5},
        {"timeout_seconds": 999999},
        {"backoff_minutes": 0},
        {"comando": "rm -rf /"},
        {"url": "http://exemplo.test"},
        {"catalog_enabled": "sim"},
    ],
)
def test_configuracao_fora_dos_limites_e_recusada(roles, agendador, corpo):
    client, cookies, _ = roles
    como(client, cookies["owner"])
    assert (
        client.put("/admin/api/sync/settings", json=corpo, headers=HEADERS).status_code
        == 422
    )
    atual = client.get("/admin/api/sync", headers=HEADERS).json()["settings"]
    assert atual["catalog_times"] == ["00:00", "08:00", "16:00"]


def test_recursos_da_comunidade_mostram_so_agregados(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    itens = client.get("/admin/api/sync/resources", headers=HEADERS).json()
    assert {i["resource"] for i in itens} == {
        "forum",
        "materials",
        "reviews",
        "tutorials",
        "reports",
        "groups",
        "lost_items",
    }
    for item in itens:
        assert set(item) == {
            "resource",
            "label",
            "last_activity_hour",
            "last_24_hours",
            "total",
        }
        if item["last_activity_hour"]:
            assert item["last_activity_hour"][14:16] == "00"  # sem minutos


def test_historico_filtra_e_pagina(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    client.post("/admin/api/sync/catalog/run", headers=HEADERS)
    esperar(client, agendador, 1)
    pagina = client.get(
        "/admin/api/sync/history?source=catalog&page_size=5", headers=HEADERS
    ).json()
    assert pagina["total"] == 1 and pagina["items"][0]["source"] == "catalog"
    assert (
        client.get("/admin/api/sync/history?source=restaurant", headers=HEADERS).json()[
            "total"
        ]
        == 0
    )
    assert (
        client.get("/admin/api/sync/history?status=hack", headers=HEADERS).status_code
        == 422
    )
    assert (
        client.get(
            "/admin/api/sync/history?page_size=1000", headers=HEADERS
        ).status_code
        == 422
    )


def test_arquivo_da_interface_e_servido_e_registrado(roles, agendador):
    client, _, _ = roles
    client.cookies.clear()
    for nome in (
        "ui",
        "help",
        "calendar",
        "approvals",
        "files",
        "network",
        "whats-new",
    ):
        assert client.get(f"/admin/assets/dashboard-{nome}.js").status_code == 200
    resposta = client.get("/admin/assets/dashboard-sync.js")
    assert resposta.status_code == 200
    assert "javascript" in resposta.headers["content-type"]
    assert "syncView" in resposta.text
    assert "dashboard-sync.js" in client.get("/admin/assets/dashboard.js").text


def test_falha_da_auditoria_nao_inicia_coleta(roles, agendador, monkeypatch):
    from api.modules.admin import service, sync

    async def falhar(*args, **kwargs):
        raise RuntimeError("auditoria indisponivel")

    monkeypatch.setattr(service, "log", falhar)
    monkeypatch.setattr(sync, "log", falhar)
    client, cookies, _ = roles
    como(client, cookies["owner"])
    with pytest.raises(RuntimeError, match="auditoria indisponivel"):
        client.post("/admin/api/sync/catalog/run", headers=HEADERS)
    assert agendador.chamadas == 0


async def test_marca_de_exclusao_e_agregada_e_nao_amplia_escopo_rls(async_database):
    from sqlalchemy import text

    from api.db.context import apply_context, use_context
    from api.modules.community.activity import record_deletion

    with use_context(scope="community_write"):
        async with async_database() as session, session.begin():
            await apply_context(session)
            await record_deletion(session, "forum")
            assert (
                await session.scalar(text("SELECT current_setting('app.scope')"))
                == "community_write"
            )
            await session.execute(
                text("SELECT followw_record_public_activity('segredo')")
            )
            rows = (
                await session.execute(
                    text(
                        "SELECT key, value FROM system_texts WHERE key LIKE 'activity.%'"
                    )
                )
            ).all()
            assert len(rows) == 1 and rows[0][0] == "activity.forum"
            assert rows[0][1][14:19] == "00:00"


def test_horario_do_circular_e_semestre_atrasado_funcionam(roles, agendador):
    from datetime import date

    from api import academic_calendar

    client, cookies, _ = roles
    como(client, cookies["owner"])
    atual = client.get("/admin/api/sync", headers=HEADERS).json()["settings"]
    alterado = client.put(
        "/admin/api/sync/settings",
        json={**atual, "transport_time": "05:30"},
        headers=HEADERS,
    )
    assert alterado.status_code == 200, alterado.text
    assert alterado.json()["transport_time"] == "05:30"
    visao = client.get("/admin/api/sync", headers=HEADERS).json()
    transporte = next(s for s in visao["sources"] if s["key"] == "transport")
    assert transporte["scheduled_times"] == ["05:30"]

    atrasado = {"semester": "2032.2", "start": "2033-01-10", "end": "2033-05-12"}
    resposta = client.put("/admin/api/calendar/dates", json=atrasado, headers=HEADERS)
    assert resposta.status_code == 200, resposta.text
    publico = client.get("/public/config").json()["calendar"]
    cal = academic_calendar.merged_calendar(json.dumps(publico))
    dias = list(academic_calendar.class_days("2032.2", calendar=cal))
    assert dias[0] == date(2033, 1, 10)
    assert dias[-1] == date(2033, 5, 12)


def test_painel_liga_e_desliga_o_agendador_e_registra(roles, agendador, database):
    from sqlalchemy import select

    from api.db.models import AdminLog

    client, cookies, _ = roles
    como(client, cookies["owner"])
    desligar = client.post(
        "/admin/api/sync/scheduler", json={"enabled": False}, headers=HEADERS
    )
    assert desligar.status_code == 200, desligar.text
    dados = client.get("/admin/api/sync", headers=HEADERS).json()
    assert dados["settings"]["scheduler_enabled"] is False
    assert dados["scheduler_enabled"] is False
    # o processo de testes não tem agendador: o painel avisa em vez de fingir que ligou
    assert dados["scheduler_process"] is False
    assert (
        client.post(
            "/admin/api/sync/scheduler", json={"enabled": True, "x": 1}, headers=HEADERS
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/admin/api/sync/scheduler", json={"enabled": True}, headers=HEADERS
        ).json()["scheduler_enabled"]
        is True
    )
    with database() as session:
        acoes = list(session.scalars(select(AdminLog.action)))
    assert acoes.count("sync.scheduler") == 2


def test_moderador_nao_mexe_no_agendador(roles, agendador):
    client, cookies, _ = roles
    como(client, cookies["moderator"])
    assert (
        client.post(
            "/admin/api/sync/scheduler", json={"enabled": False}, headers=HEADERS
        ).status_code
        == 403
    )


def test_detalhes_das_fontes_mostram_anos_do_dpo_e_numeros_do_catalogo(
    roles, agendador, tmp_path, monkeypatch
):
    semente = tmp_path / "semente.json"
    semente.write_text(
        json.dumps(
            {
                "edicoes": {
                    "2016": {
                        "origem": "pdf",
                        "cursos": [
                            {
                                "nome": "A",
                                "grau": "B",
                                "turno": "Integral",
                                "formados": [0, 0, 3],
                            }
                        ],
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("DPO_SEED_PATH", str(semente))
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    detalhes = client.get("/admin/api/sync/details", headers=HEADERS)
    assert detalhes.status_code == 200, detalhes.text
    dados = detalhes.json()
    assert set(dados) == {
        "catalog",
        "cebraspe",
        "equivalences",
        "restaurant",
        "transport",
        "tamburetei",
        "dpo",
    }
    (edicoes,) = dados["dpo"]["tables"]
    assert edicoes["rows"] == [
        ["2016", "PDF (lido uma vez)", "Fechada", "1", "formados", "Semente do projeto"]
    ]
    rotulos = [fato["label"] for fato in dados["equivalences"]["facts"]]
    assert "Disciplinas com equivalência geral" in rotulos
    assert "Regras que valem só num currículo" in rotulos


def test_catalogo_e_equivalencias_nao_rodam_juntos(roles, agendador):
    """Os dois escrevem nos mesmos CSVs: com um em andamento, o outro espera."""
    import asyncio

    from api.modules.sync.service import Outcome

    async def demorada(_settings):
        await asyncio.sleep(30)
        return Outcome("success", 1, "x")

    agendador_real = __import__("api.modules.sync.scheduler", fromlist=["x"])._scheduler
    agendador_real.executors["catalog"] = demorada
    client, cookies, _ = roles
    como(client, cookies["administrator"])
    url = "/admin/api/sync/{}/run"
    assert client.post(url.format("catalog"), headers=HEADERS).status_code == 202
    assert client.post(url.format("equivalences"), headers=HEADERS).status_code == 409
    client.post("/admin/api/sync/catalog/cancel", headers=HEADERS)
