"""Aba "Rede": o que é barrado, o que nunca é, e o que fica guardado."""

import pytest
from sqlalchemy import text

from api import network_guard as guard
from api.db.context import apply_context, use_context
from api.modules.admin import network

from . import test_admin_security as admin

owner, roles = admin.owner, admin.roles
ROTA = "/public/config/version"
BASE = "/admin/api/network"
# Endereços públicos: os das faixas de documentação contam como internos para o Python.
EU, ESTRANGEIRO, BRASILEIRO = "200.19.0.10", "8.8.8.8", "200.130.1.1"


@pytest.fixture
def rede(owner, client, monkeypatch):
    from api.db.main import get_sessionmaker
    from api.main import app

    guard.reset()
    # O middleware abre a própria sessão: precisa apontar para o banco deste processo de teste.
    monkeypatch.setattr(
        guard, "async_session", app.dependency_overrides[get_sessionmaker]()
    )
    origem = {"ip": EU}
    for modulo in (guard, network):
        monkeypatch.setattr(modulo, "_client_host", lambda _request: origem["ip"])

    def como(ip, path=ROTA, **headers):
        origem["ip"] = ip
        try:
            return client.get(path, headers=headers)
        finally:
            origem["ip"] = EU

    client.como = como
    yield client
    guard.reset()


def salvar(client, **regras):
    return client.put(f"{BASE}/settings", json=regras, headers=admin.HEADERS)


def test_tudo_comeca_desligado(rede):
    assert rede.como(ESTRANGEIRO).status_code == 200
    assert rede.como(ESTRANGEIRO, "/.env").status_code == 404
    assert rede.como(ESTRANGEIRO, "/.env").status_code == 404
    assert rede.como(ESTRANGEIRO).status_code == 200
    estado = rede.get(BASE, headers=admin.HEADERS).json()
    assert estado["settings"]["brazil_only"] is False
    assert estado["settings"]["honeypot"]["enabled"] is False
    assert estado["bans"] == []


def test_lista_bloqueia_liberacao_vence_e_painel_fica_de_fora(rede):
    assert salvar(rede, block=["8.8.8.0/24"]).status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 403
    assert rede.como(BRASILEIRO).status_code == 200
    assert rede.como(ESTRANGEIRO, "/admin").status_code == 200
    assert rede.como("127.0.0.1").status_code == 200
    assert salvar(rede, block=["8.8.8.0/24"], allow=[ESTRANGEIRO]).status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 200


def test_regras_perigosas_sao_recusadas(rede):
    assert salvar(rede, block=["0.0.0.0/0"]).status_code == 422
    assert salvar(rede, block=["isto não é ip"]).status_code == 422
    assert salvar(rede, block=[EU]).status_code == 409
    assert salvar(rede, brazil_only=True).status_code == 409
    assert rede.como(EU).status_code == 200


def test_painel_explica_o_valor_recusado_e_o_app_nao_repete_o_que_o_aluno_mandou(
    rede, client
):
    recusa = salvar(rede, honeypot={"custom_paths": ["sem barra"]}).json()["detail"][0]
    assert recusa["loc"][-2:] == ["honeypot", "custom_paths"]
    assert recusa["msg"] == "Cada caminho começa com / e não tem espaços."

    publica = client.get("/public/search", params={"q": "x" * 5000, "types": "segredo"})
    assert publica.status_code == 422
    assert {item["msg"] for item in publica.json()["detail"]} == {"Entrada inválida."}
    assert "segredo" not in publica.text


def test_armadilha_bloqueia_sem_guardar_o_endereco(rede, database):
    ligada = {"enabled": True, "hits": 2, "ban_hours": 1}
    assert salvar(rede, honeypot=ligada).status_code == 200
    # um navegador enganado por outro site não é bloqueado
    for _ in range(3):
        rede.como(BRASILEIRO, "/.env", **{"Sec-Fetch-Site": "cross-site"})
    assert rede.como(BRASILEIRO).status_code == 200

    assert rede.como(ESTRANGEIRO, "/.env").status_code == 404
    assert rede.como(ESTRANGEIRO).status_code == 200
    assert rede.como(ESTRANGEIRO, "/wp-login.php").status_code == 404
    assert rede.como(ESTRANGEIRO).status_code == 403
    with database() as session:
        linha = session.execute(text("SELECT digest, reason FROM network_bans")).one()
    assert "8.8.8.8" not in linha.digest and linha.reason == "armadilha"
    estado = rede.get(BASE, headers=admin.HEADERS).json()
    assert estado["bans"][0]["reason"] == "Caiu em uma armadilha"
    assert "8.8.8.8" not in str(estado["bans"])

    liberado = rede.delete(
        f"{BASE}/bans", params={"id": estado["bans"][0]["id"]}, headers=admin.HEADERS
    )
    assert liberado.json() == {"removed": 1}
    assert rede.como(ESTRANGEIRO).status_code == 200


def test_pedidos_simultaneos_nao_contam_como_reincidencia(rede, database):
    from ipaddress import ip_address

    regra = {"enabled": True, "hits": 2, "ban_hours": 1, "progressive": True}
    assert salvar(rede, honeypot=regra).status_code == 200
    regras = guard.NetworkSettings(honeypot=regra)

    def punicao():
        with database() as session:
            return session.execute(
                text(
                    "SELECT strikes, extract(epoch FROM expires_at - now()) / 3600 "
                    "FROM network_bans"
                )
            ).one()

    # Dois processos, cada um com a própria memória, punem o mesmo endereço ao mesmo tempo.
    for _ in range(5):
        rede.portal.call(
            guard.ban, guard.State(regras), ip_address(ESTRANGEIRO), "armadilha", 1
        )
    strikes, horas = punicao()
    assert strikes == 1 and horas <= 1

    with database() as session:
        session.execute(
            text("UPDATE network_bans SET expires_at = now() - interval '1 hour'")
        )
        session.commit()
    rede.portal.call(
        guard.ban, guard.State(regras), ip_address(ESTRANGEIRO), "armadilha", 1
    )
    strikes, horas = punicao()
    assert strikes == 2 and 1 < horas <= 2


def test_so_brasil_usa_a_lista_baixada(rede, monkeypatch):
    registro = (
        "lacnic|BR|ipv4|200.0.0.0|16777216|20000101|allocated\n"
        "lacnic|BR|ipv6|2801:80::|32|20000101|allocated\n"
        "lacnic|AR|ipv4|181.0.0.0|256|20000101|allocated\n"
    )

    async def baixar():
        return registro

    monkeypatch.setattr(network, "download_registry", baixar)
    curta = rede.post(f"{BASE}/brazil", headers=admin.HEADERS)
    assert curta.status_code == 502, "uma lista truncada não pode entrar"
    monkeypatch.setattr(network, "MIN_RANGES", 1)
    baixada = rede.post(f"{BASE}/brazil", headers=admin.HEADERS)
    assert baixada.json()["brazil"]["ranges"] == 2
    assert salvar(rede, brazil_only=True).status_code == 200
    assert rede.como(BRASILEIRO).status_code == 200
    assert rede.como("2801:80::1").status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 403
    assert rede.como("181.0.0.1").status_code == 403


def test_varredores_sao_barrados_quando_ligado(rede):
    agente = {"User-Agent": "sqlmap/1.8"}
    assert rede.como(ESTRANGEIRO, **agente).status_code == 200
    assert salvar(rede, block_scanners=True).status_code == 200
    assert rede.como(ESTRANGEIRO, **agente).status_code == 403


def test_nenhuma_rota_do_app_cai_em_armadilha(todas_as_rotas):
    from api.main import app

    caminhos = [caminho for caminho, _ in todas_as_rotas(app)]
    assert "/public/config" in caminhos, "as rotas incluídas precisam entrar na conta"
    assert not [path for path in caminhos if guard.TRAPS.match(path)]


def test_so_quem_configura_mexe_na_rede(roles, client):
    _, sessoes, _ = roles
    client.cookies.clear()
    client.cookies.update(sessoes["moderator"])
    assert client.get(BASE, headers=admin.HEADERS).status_code == 403
    client.cookies.clear()
    assert client.get(BASE, headers=admin.HEADERS).status_code == 401


def test_padrao_das_armadilhas_e_digitado_na_barra(rede):
    estado = rede.get(BASE, headers=admin.HEADERS).json()
    assert estado["settings"]["honeypot"]["hits"] == 2
    assert estado["settings"]["honeypot"]["ban_hours"] == 24
    assert salvar(rede, honeypot={"enabled": True}).status_code == 200
    # quem digita o endereço na barra do navegador também conta
    for _ in range(2):
        rede.como(ESTRANGEIRO, "/.env", **{"Sec-Fetch-Site": "none"})
    assert rede.como(ESTRANGEIRO).status_code == 403


def test_endereco_inexistente_e_caminho_proprio_contam_so_quando_ligados(rede):
    assert salvar(rede, honeypot={"enabled": True}).status_code == 200
    for _ in range(3):
        rede.como(ESTRANGEIRO, "/nao-existe")
    assert rede.como(ESTRANGEIRO).status_code == 200
    ligada = {"enabled": True, "unknown_paths": True, "custom_paths": ["/backup.zip"]}
    assert salvar(rede, honeypot=ligada).status_code == 200
    # recurso que não existe dentro de uma rota real não é ataque
    for _ in range(3):
        rede.como(ESTRANGEIRO, "/public/subjects/XXX0000/outcomes")
    assert rede.como(ESTRANGEIRO).status_code == 200
    rede.como(ESTRANGEIRO, "/backup.zip")
    rede.como(ESTRANGEIRO, "/nao-existe")
    assert rede.como(ESTRANGEIRO).status_code == 403


def test_modo_observar_registra_sem_barrar(rede):
    assert salvar(rede, mode="observar", block=["8.8.8.0/24"]).status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 200
    estado = rede.get(BASE, headers=admin.HEADERS).json()
    assert estado["recent"][0] | {"at": ""} == {
        "at": "",
        "reason": "Faixa bloqueada por você",
        "observed": True,
    }


def test_excesso_de_pedidos_e_senha_errada_bloqueiam(rede):
    limite = {"enabled": True, "amount": 3, "window_minutes": 1, "ban_hours": 1}
    assert salvar(rede, flood=limite).status_code == 200
    codigos = [rede.como(ESTRANGEIRO).status_code for _ in range(5)]
    assert codigos == [200, 200, 200, 403, 403]
    assert rede.como(BRASILEIRO).status_code == 200


def test_programas_recusados(rede):
    assert salvar(rede, blocked_agents=["mozilla"]).status_code == 422
    assert salvar(rede, blocked_agents=["python-requests"]).status_code == 200
    agente = {"User-Agent": "python-requests/2.32"}
    assert rede.como(ESTRANGEIRO, **agente).status_code == 403
    assert rede.como(ESTRANGEIRO, **{"User-Agent": ""}).status_code == 200
    assert salvar(rede, block_empty_agent=True).status_code == 200
    assert rede.como(ESTRANGEIRO, **{"User-Agent": ""}).status_code == 403


def test_lista_publica_e_simulador(rede, monkeypatch):
    assert salvar(rede, lists={"tor": True}).status_code == 409

    async def baixar(url):
        return '8.8.8.8\n{"cidr": "9.9.9.0/24"}\n0.0.0.0/0\n# comentário\n'

    monkeypatch.setattr(network, "download", baixar)
    monkeypatch.setitem(network.MIN_LIST, "tor", 2)
    baixada = rede.post(f"{BASE}/lists/tor", headers=admin.HEADERS)
    assert baixada.status_code == 200, baixada.text
    assert next(i for i in baixada.json()["lists"] if i["id"] == "tor")["ranges"] == 2
    assert salvar(rede, lists={"tor": True}).status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 403
    assert rede.como(BRASILEIRO).status_code == 200

    def simular(**corpo):
        return rede.post(f"{BASE}/test", json=corpo, headers=admin.HEADERS).json()

    assert simular(address="9.9.9.9") == {
        "blocked": True,
        "reason": "Saídas da rede Tor",
    }
    assert simular(address=BRASILEIRO)["blocked"] is False
    # o painel e a verificação de saúde ficam de fora: o simulador não pode dizer o contrário
    for caminho in ("/admin", "/admin/api/network", "/health/live"):
        assert simular(address="9.9.9.9", path=caminho)["blocked"] is False
        assert rede.como("9.9.9.9", caminho).status_code != 403
    assert simular(address="127.0.0.1")["blocked"] is False


def test_isencoes_exatas_mescla_de_faixas_e_dobra_progressiva(rede):
    from ipaddress import ip_address

    from api.network_guard import Ranges, is_exempt

    assert is_exempt("/admin") is True
    assert is_exempt("/admin/api/network") is True
    assert is_exempt("/admin.php") is False
    assert is_exempt("/health/live") is True
    assert is_exempt("/healthcheck") is False

    faixas = Ranges("10.0.0.0/25\n10.0.0.64/26\n10.0.0.128/25")
    assert ip_address("10.0.0.1") in faixas
    assert ip_address("10.0.0.200") in faixas
    assert ip_address("10.0.1.1") not in faixas

    atual = rede.get(BASE, headers=admin.HEADERS).json()["settings"]
    atual["flood"]["progressive"] = True
    atual["passwords"]["progressive"] = True
    salvo = rede.put(f"{BASE}/settings", json=atual, headers=admin.HEADERS)
    assert salvo.status_code == 200, salvo.text
    atualizado = rede.get(BASE, headers=admin.HEADERS).json()["settings"]
    assert atualizado["flood"]["progressive"] is True
    assert atualizado["passwords"]["progressive"] is True


def test_implantacao_so_do_brasil_barra_antes_e_depois_da_lista(rede, monkeypatch):
    monkeypatch.setattr(guard.app_settings, "brazil_only", True)

    # sem lista nenhuma: ninguém de fora da rede interna entra, a rede interna sim
    guard.reset()
    assert rede.como(ESTRANGEIRO).status_code == 403
    assert rede.como(BRASILEIRO).status_code == 403
    assert rede.como("127.0.0.1").status_code == 200

    async def gravar():
        async with guard.async_session.begin() as session:
            await apply_context(session)
            await network.save(session, guard.BRAZIL_KEY, f"{BRASILEIRO}/32")

    with use_context(scope="admin"):
        rede.portal.call(gravar)
    guard.reset()

    assert rede.como(BRASILEIRO).status_code == 200
    assert rede.como(ESTRANGEIRO).status_code == 403
    # quem administra desliga pelo painel (ex.: o bloqueio fica no Cloudflare) e religa
    assert salvar(rede, brazil_only=False).status_code == 200
    guard.reset()
    assert rede.como(ESTRANGEIRO).status_code == 200
    estado = rede.get(BASE, headers=admin.HEADERS).json()
    assert estado["settings"]["brazil_only"] is False
    assert salvar(rede, brazil_only=True, allow=[EU]).status_code == 200
    guard.reset()
    assert rede.como(ESTRANGEIRO).status_code == 403


def test_painel_decide_o_que_fazer_sem_a_lista(rede, monkeypatch):
    monkeypatch.setattr(guard.app_settings, "brazil_only", True)
    guard.reset()
    assert rede.como(ESTRANGEIRO).status_code == 403
    regras = guard.read_settings_value(None).model_dump()
    regras |= {"brazil_only": False, "block_without_list": False}
    assert salvar(rede, **regras).status_code == 200
    guard.reset()
    assert rede.como(ESTRANGEIRO).status_code == 200
