"""Escolha de vínculo no login e recap mensal (com a trava contra o Wrapped)."""

from sqlalchemy import text

from api import test_account
from api.core.config import settings

from . import test_admin_security as admin

owner = admin.owner
FLAGS = "/admin/api/flags"
CONTA = {"registration": test_account.REGISTRATION, "password": test_account.PASSWORD}


def ligar(client, key, enabled=True):
    response = client.put(
        f"{FLAGS}/{key}", json={"enabled": enabled}, headers=admin.HEADERS
    )
    assert response.status_code == 200, response.text


def bandeiras(client):
    return client.get("/public/config").json()["flags"]


def test_ligar_um_desliga_o_outro(owner, client):
    ligar(client, "recap")
    assert bandeiras(client)["recap"] is True
    assert bandeiras(client)["wrapped"] is False
    ligar(client, "wrapped")
    assert bandeiras(client)["wrapped"] is True
    assert bandeiras(client)["recap"] is False


def test_conta_de_teste_desligada_nao_entra(client):
    assert client.post("/auth/sigaa", json=CONTA).status_code == 401


def test_conta_de_teste_nao_existe_em_producao(owner, client, monkeypatch):
    ligar(client, "test_account")
    with monkeypatch.context() as producao:
        producao.setattr(settings, "environment", "production")
        assert test_account.transport(test_account.REGISTRATION) is None
        assert not test_account.available()
    monkeypatch.setattr(test_account, "available", lambda: False)
    assert client.post("/auth/sigaa", json=CONTA).status_code == 401


def test_sem_a_escolha_ligada_o_login_continua_falhando(owner, client):
    ligar(client, "test_account")
    response = client.post("/auth/sigaa", json=CONTA)
    assert response.status_code == 502, response.text
    assert "refresh_token" not in client.cookies


def test_escolhe_o_vinculo_e_troca_sem_a_senha(owner, client):
    ligar(client, "test_account")
    ligar(client, "multiple_links")

    recusa = client.post("/auth/sigaa", json=CONTA)
    assert recusa.status_code == 409, recusa.text
    assert recusa.headers["cache-control"] == "no-store"
    links = recusa.json()["detail"]["links"]
    assert [link["id"] for link in links] == ["000000001", "000000002"]
    assert all(link["supported"] for link in links)
    assert "refresh_token" not in client.cookies

    entrada = client.post("/auth/sigaa", json={**CONTA, "link": "000000001"})
    assert entrada.status_code == 200, entrada.text
    assert client.get("/me").json()["registration"] == "000000001"
    assert client.get("/auth/sigaa/link").json() == {"chosen": True}

    lista = client.post("/auth/sigaa/link", json={})
    assert lista.status_code == 409, lista.text
    troca = client.post("/auth/sigaa/link", json={"link": "000000002"})
    assert troca.status_code == 200, troca.text
    assert client.get("/me").json()["registration"] == "000000002"

    assert client.delete("/auth/sigaa").status_code == 200
    assert client.get("/auth/sigaa/link").json() == {"chosen": False}


def test_o_vinculo_escolhido_nao_vai_para_o_banco(owner, client, database):
    ligar(client, "test_account")
    ligar(client, "multiple_links")
    client.post("/auth/sigaa", json={**CONTA, "link": "000000002"})
    assert client.get("/me").status_code == 200
    with database() as connection:
        tables = connection.execute(
            text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        ).scalars()
        dump = " ".join(
            str(row)
            for table in tables.all()
            for row in connection.execute(text(f'SELECT * FROM "{table}"')).all()
        )
    for dado in ("000000002", "000000000", "teste123", "CONTA DE TESTE"):
        assert dado not in dump


def test_trocar_exige_sessao(client):
    assert client.post("/auth/sigaa/link", json={}).status_code == 401


def test_recap_salva_valida_e_publica(owner, client):
    base = "/admin/api/recap"
    config = client.get(base, headers=admin.HEADERS).json()
    assert config["mode"] == "monthly"
    salvo = client.put(
        base,
        json={**config, "start_day": 1, "title": "Seu mês"},
        headers=admin.HEADERS,
    )
    assert salvo.status_code == 200, salvo.text
    assert client.get("/public/config").json()["recap"]["start_day"] == 1
    invalido = {**config, "mode": "dates", "opens": "2026-10-10", "closes": ""}
    assert client.put(base, json=invalido, headers=admin.HEADERS).status_code == 422


def test_recap_exige_sessao_administrativa(client):
    assert client.put("/admin/api/recap", json={}).status_code in (401, 403)
