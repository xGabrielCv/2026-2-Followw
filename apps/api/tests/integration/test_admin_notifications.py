"""Painel: aba Notificações (avisos no celular)."""

import importlib.util
import pathlib
import re

import pytest

from api import notify
from api.core.config import settings

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles


@pytest.fixture
def servidor(monkeypatch):
    notify._MEMORY_STATE.clear()
    monkeypatch.setattr(settings, "ntfy_url", "http://ntfy.test")
    enviados = []

    async def falso(self, cfg, message, client=None):
        enviados.append(message)
        return "id1"

    monkeypatch.setattr(notify.Notifier, "_send", falso)

    async def saudavel(client=None):
        return {"configured": True, "reachable": True, "detail": "ok"}

    monkeypatch.setattr(notify, "server_status", saudavel)
    return enviados


def _como(roles, papel):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies[papel])
    return client


def test_moderador_nao_ve_as_notificacoes(roles, servidor):
    client = _como(roles, "moderator")
    assert client.get("/admin/api/notifications", headers=HEADERS).status_code == 403
    assert (
        client.post(
            "/admin/api/notifications/test", json={"event": "teste"}, headers=HEADERS
        ).status_code
        == 403
    )


def test_painel_mostra_tipos_topicos_e_previas_de_todos_os_avisos(roles, servidor):
    client = _como(roles, "administrator")
    dados = client.get("/admin/api/notifications", headers=HEADERS).json()
    assert set(dados["topics"]) == {"urgente", "avisos", "relatorios"}
    assert {item["key"] for item in dados["catalog"]} == set(notify.CATALOG)
    for chave in notify.CATALOG:
        previa = dados["previews"][chave]["alert"]
        assert previa["title"] and previa["body"]
    assert "recovered" in dados["previews"]["site_fora"]
    assert "Resumo de ontem" in dados["previews"]["relatorio_diario"]["alert"]["title"]
    assert dados["config"]["enabled"] is False and dados["server"]["reachable"]
    assert dados["subscribe"]["topics"]["urgente"]["name"] == "followw-urgente"
    assert "segredo" not in str(dados).lower() or "senha" in str(dados).lower()


def test_so_quem_configura_muda_e_a_previa_segue_a_configuracao(roles, servidor):
    client = _como(roles, "owner")
    atual = client.get("/admin/api/notifications", headers=HEADERS).json()["config"]
    atual["topics"] = {"urgente": "socorro", "avisos": "avisos", "relatorios": "dia"}
    atual["events"]["deploy_ok"]["enabled"] = False
    atual["events"]["deploy_ok"]["topic"] = "relatorios"
    resposta = client.put(
        "/admin/api/notifications/config", json=atual, headers=HEADERS
    )
    assert resposta.status_code == 200, resposta.text
    dados = resposta.json()
    assert dados["subscribe"]["topics"]["urgente"]["name"] == "followw-socorro"
    assert dados["previews"]["deploy_ok"]["alert"]["topic_name"] == "followw-dia"
    assert dados["config"]["events"]["deploy_ok"]["enabled"] is False
    for ruim in (
        {**atual, "topics": {"urgente": "a", "avisos": "a", "relatorios": "b"}},
        {**atual, "hourly_cap": 0},
        {**atual, "quiet_start": "99:99"},
        {**atual, "extra": 1},
        {**atual, "events": {"inventado": {"enabled": True}}},
    ):
        assert (
            client.put(
                "/admin/api/notifications/config", json=ruim, headers=HEADERS
            ).status_code
            == 422
        )
    client = _como(roles, "moderator")
    assert (
        client.put(
            "/admin/api/notifications/config", json=atual, headers=HEADERS
        ).status_code
        == 403
    )


def test_teste_manda_de_verdade_marca_como_teste_e_fica_no_historico(roles, servidor):
    client = _como(roles, "administrator")
    resposta = client.post(
        "/admin/api/notifications/test", json={"event": "site_fora"}, headers=HEADERS
    )
    assert resposta.status_code == 200, resposta.text
    assert servidor[0].title.startswith("🧪 TESTE")
    assert servidor[0].topic == "urgente"
    historico = resposta.json()["ledger"]
    assert historico[0]["test"] is True and historico[0]["state"] == "enviada"
    assert "body" not in historico[0]
    assert (
        client.post(
            "/admin/api/notifications/test",
            json={"event": "nao_existe"},
            headers=HEADERS,
        ).status_code
        == 404
    )


def test_sem_servidor_instalado_o_teste_explica_e_o_painel_so_mostra_previas(
    roles, servidor, monkeypatch
):
    monkeypatch.setattr(settings, "ntfy_url", "")
    client = _como(roles, "administrator")
    resposta = client.post(
        "/admin/api/notifications/test", json={"event": "teste"}, headers=HEADERS
    )
    assert (
        resposta.status_code == 409
        and "não está instalado" in resposta.json()["detail"]
    )
    assert servidor == []


def test_previa_com_numeros_de_agora_nao_envia_nada(roles, servidor):
    client = _como(roles, "administrator")
    resposta = client.get(
        "/admin/api/notifications/preview?event=relatorio_semanal&live=true",
        headers=HEADERS,
    )
    assert resposta.status_code == 200, resposta.text
    assert "Resumo da semana" in resposta.json()["alert"]["title"]
    assert servidor == []
    assert (
        client.get(
            "/admin/api/notifications/preview?event=x", headers=HEADERS
        ).status_code
        == 404
    )


def test_o_painel_serve_a_aba_nova_e_o_deploy_tem_nome_claro(roles):
    client = _como(roles, "owner")
    assert client.get("/admin/assets/dashboard-notify.js").status_code == 200
    assert "notifyView" in client.get("/admin/assets/dashboard-notify.js").text
    pagina = client.get("/admin").text
    assert 'data-view="notify"' in pagina and ">Notificações<" in pagina
    assert 'data-view="deploy"' in pagina and ">Deploy<" in pagina


def test_todo_intervalo_de_partida_pode_ser_escolhido_de_novo_no_painel():
    pagina = (
        pathlib.Path(notify.__file__).parent / "modules/admin/dashboard-notify.js"
    ).read_text(encoding="utf-8")
    lista = re.search(r"const COOLDOWNS = (\[\[.*?\]\]);", pagina).group(1)
    opcoes = {int(minutos) for minutos in re.findall(r"\[(\d+),", lista)}
    padroes = {
        aviso.cooldown_minutes for aviso in notify.CATALOG.values() if not aviso.report
    }
    assert padroes - opcoes == set()


def test_ligar_tudo_e_pausar_pelo_painel(roles, servidor):
    client = _como(roles, "owner")
    atual = client.get("/admin/api/notifications", headers=HEADERS).json()["config"]
    ligado = client.put(
        "/admin/api/notifications/config",
        json={**atual, "enabled": True},
        headers=HEADERS,
    ).json()
    assert (
        ligado["config"]["enabled"] is True and ligado["status"]["paused_until"] is None
    )
    pausado = client.post(
        "/admin/api/notifications/pause", json={"minutes": 60}, headers=HEADERS
    )
    assert pausado.status_code == 200 and pausado.json()["paused_until"]
    assert (
        client.post(
            "/admin/api/notifications/pause", json={"minutes": 0}, headers=HEADERS
        ).json()["paused_until"]
        is None
    )
    assert (
        client.post(
            "/admin/api/notifications/pause", json={"minutes": 99999}, headers=HEADERS
        ).status_code
        == 422
    )
    client = _como(roles, "moderator")
    assert (
        client.post(
            "/admin/api/notifications/pause", json={"minutes": 5}, headers=HEADERS
        ).status_code
        == 403
    )
