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
    assert client.get("/auth/sigaa/link").json() == {"switchable": True}

    lista = client.post("/auth/sigaa/link", json={})
    assert lista.status_code == 409, lista.text
    troca = client.post("/auth/sigaa/link", json={"link": "000000002"})
    assert troca.status_code == 200, troca.text
    assert client.get("/me").json()["registration"] == "000000002"

    assert client.delete("/auth/sigaa").status_code == 200
    assert client.get("/auth/sigaa/link").json() == {"switchable": False}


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


def configurar(client, **campos):
    base = "/admin/api/vinculos"
    config = client.get(base, headers=admin.HEADERS).json()
    response = client.put(base, json={**config, **campos}, headers=admin.HEADERS)
    assert response.status_code == 200, response.text


def preparar(client):
    ligar(client, "test_account")
    ligar(client, "multiple_links")


def test_auditoria_nao_repete_o_texto_livre_da_janela(owner, client, database):
    from sqlalchemy import select

    from api.db.models import AdminLog

    mensagem = "Texto sintético que não pertence à auditoria"
    configurar(client, message=mensagem)
    with database.begin() as session:
        entry = session.scalar(
            select(AdminLog).where(AdminLog.action == "links.change")
        )
    assert entry is not None
    assert mensagem not in (entry.detail or "")


def entrar(client, link=None):
    response = client.post("/auth/sigaa", json={**CONTA, "link": link})
    assert response.status_code == 200, response.text


def matricula(client):
    return client.get("/me").json()["registration"]


def test_um_vinculo_so_entra_direto_e_sem_botao_de_troca(owner, client, monkeypatch):
    monkeypatch.setattr(test_account, "_LINKS", {"1": test_account._LINKS["1"]})
    preparar(client)
    entrar(client)
    assert matricula(client) == "000000001"
    assert client.get("/auth/sigaa/link").json() == {"switchable": False}


def test_vinculo_solicitado_que_sumiu_nao_abre_outro_automaticamente(
    owner, client, monkeypatch
):
    monkeypatch.setattr(test_account, "_LINKS", {"1": test_account._LINKS["1"]})
    preparar(client)
    response = client.post("/auth/sigaa", json={**CONTA, "link": "000000002"})
    assert response.status_code == 409
    assert [option["id"] for option in response.json()["detail"]["links"]] == [
        "000000001"
    ]
    assert client.get("/me").status_code == 401


def _com_docente() -> str:
    pagina = test_account._links_page()
    primeira, separador, resto = pagina.partition("</tr>")
    return primeira + separador + resto.replace("<td>Discente</td>", "<td>Docente</td>")


def test_so_um_utilizavel_entra_direto_e_o_painel_muda_isso(owner, client, monkeypatch):
    pagina = _com_docente()
    monkeypatch.setattr(test_account, "_links_page", lambda: pagina)
    preparar(client)
    entrar(client)
    assert matricula(client) == "000000001"
    assert client.get("/auth/sigaa/link").json() == {"switchable": False}

    configurar(client, auto_single=False)
    client.cookies.delete("link_choice")
    recusa = client.post("/auth/sigaa", json=CONTA)
    assert recusa.status_code == 409
    assert [x["supported"] for x in recusa.json()["detail"]["links"]] == [True, False]

    configurar(client, auto_single=False, hide_unsupported=True)
    recusa = client.post("/auth/sigaa", json=CONTA)
    assert [x["id"] for x in recusa.json()["detail"]["links"]] == ["000000001"]


def test_troca_desligada_no_painel_some_e_e_recusada(owner, client):
    preparar(client)
    entrar(client, "000000001")
    configurar(client, allow_switch=False)
    assert client.get("/auth/sigaa/link").json() == {"switchable": False}
    assert client.post("/auth/sigaa/link", json={}).status_code == 404


def test_resposta_atrasada_do_vinculo_anterior_nao_e_aproveitada(owner, client):
    preparar(client)
    entrar(client, "000000001")
    antigos = {nome: client.cookies.get(nome) for nome in ("access_token", "profile")}
    trocar = client.post("/auth/sigaa/link", json={"link": "000000002"})
    assert trocar.status_code == 200, trocar.text
    # como se uma resposta antiga chegasse depois e regravasse sessão e perfil
    for nome, valor in antigos.items():
        client.cookies.delete(nome)
        client.cookies.set(nome, valor)
    assert matricula(client) == "000000002"


def test_requisicao_comum_nao_regrava_a_escolha(owner, client):
    preparar(client)
    entrar(client, "000000002")
    resposta = client.get("/classrooms")
    assert resposta.status_code == 200, resposta.text
    assert "refresh_token=" not in resposta.headers.get("set-cookie", "")


def test_vinculo_que_deixou_de_existir_pede_login_de_novo(owner, client, monkeypatch):
    preparar(client)
    entrar(client, "000000002")
    monkeypatch.setattr(
        test_account,
        "_LINKS",
        {
            "1": test_account._LINKS["1"],
            "3": ("000000003", *test_account._LINKS["1"][1:]),
        },
    )
    client.cookies.delete("access_token")
    resposta = client.get("/classrooms")
    assert resposta.status_code == 401, resposta.text


def test_trocar_exige_sessao(client):
    assert client.post("/auth/sigaa/link", json={}).status_code == 401


def test_recap_salva_valida_e_publica(owner, client):
    base = "/admin/api/recap"
    config = client.get(base, headers=admin.HEADERS).json()
    assert config["mode"] == "monthly"
    salvo = client.put(
        base,
        json={**config, "days_before": 3, "title": "Seu mês"},
        headers=admin.HEADERS,
    )
    assert salvo.status_code == 200, salvo.text
    assert client.get("/public/config").json()["recap"]["days_before"] == 3
    sem_cartas = {**config, **{key: False for key in config if key.startswith("card_")}}
    assert client.put(base, json=sem_cartas, headers=admin.HEADERS).status_code == 422
    periodo = {"opens": "2026-10-10", "closes": "2026-10-20", "month": "auto"}
    for periodos in (
        [],
        [{**periodo, "closes": "2026-10-01"}],
        [{**periodo, "opens": "2026-02-31"}],
    ):
        invalido = {**config, "mode": "dates", "periods": periodos}
        resposta = client.put(base, json=invalido, headers=admin.HEADERS)
        assert resposta.status_code == 422, resposta.text
    marcado = {**config, "mode": "dates", "periods": [periodo]}
    assert client.put(base, json=marcado, headers=admin.HEADERS).status_code == 200
    assert client.get("/public/config").json()["recap"]["periods"] == [periodo]


def test_recap_valida_bloqueios_e_fim_de_semestre(owner, client):
    base = "/admin/api/recap"
    config = client.get(base, headers=admin.HEADERS).json()
    assert (config["days_before"], config["days_after"]) == (5, 5)
    assert config["history"] is True and config["subjects_limit"] == 0
    data = {"opens": "2026-12-20", "closes": "2026-12-30"}
    valido = {
        **config,
        "blocked": [{"starts": "2027-01-10", "ends": "2027-02-20"}],
        "semester_end": "date",
        "semester_ends": [{"semester": "2026.2", **data}],
    }
    resposta = client.put(base, json=valido, headers=admin.HEADERS)
    assert resposta.status_code == 200, resposta.text
    publico = client.get("/public/config").json()["recap"]
    assert publico["blocked"] == valido["blocked"]
    assert publico["semester_ends"] == valido["semester_ends"]
    for campos in (
        {"blocked": [{"starts": "2027-02-20", "ends": "2027-01-10"}]},
        {"semester_ends": [{"semester": "2026", **data}]},
        {"semester_end": "nunca"},
        {"days_before": 0},
        {"days_after": 16},
        {"history_months": 25},
        {"subjects_limit": 13},
    ):
        resposta = client.put(base, json={**config, **campos}, headers=admin.HEADERS)
        assert resposta.status_code == 422, campos


def test_painel_recebe_os_periodos_de_aula(owner, client):
    resposta = client.get("/admin/api/recap/semesters", headers=admin.HEADERS)
    assert resposta.status_code == 200, resposta.text
    codigos = [item["semester"] for item in resposta.json()]
    assert codigos == sorted(codigos) and "2026.2" in codigos
    assert all(item["start"] < item["end"] for item in resposta.json())


def expirar_sessao(client):
    for nome in ("access_token", "refresh_token", "profile"):
        client.cookies.delete(nome)


def test_lembra_o_vinculo_quando_a_sessao_expira_e_esquece_ao_sair(owner, client):
    preparar(client)
    entrar(client, "000000002")
    assert client.cookies.get("link_choice")
    expirar_sessao(client)
    entrar(client)
    assert matricula(client) == "000000002"
    # a troca passa a ser a lembrada
    client.post("/auth/sigaa/link", json={"link": "000000001"})
    expirar_sessao(client)
    entrar(client)
    assert matricula(client) == "000000001"
    assert client.delete("/auth/sigaa").status_code == 200
    assert client.post("/auth/sigaa", json=CONTA).status_code == 409


def test_com_a_lembranca_desligada_sempre_pergunta(owner, client):
    preparar(client)
    configurar(client, remember_days=0, message="Qual curso?")
    entrar(client, "000000002")
    assert not client.cookies.get("link_choice")
    expirar_sessao(client)
    recusa = client.post("/auth/sigaa", json=CONTA)
    assert recusa.status_code == 409
    assert recusa.json()["detail"]["message"] == "Qual curso?"


def test_lembranca_de_outro_login_ou_adulterada_e_ignorada(owner, client):
    from api.cookies import encrypt_cookie

    preparar(client)
    futuro = 4_000_000_000
    for valor in (
        encrypt_cookie(
            "link_choice",
            {"registration": "111111111", "link": "000000002", "exp": futuro},
        ),
        "lixo",
    ):
        client.cookies.set("link_choice", valor)
        assert client.post("/auth/sigaa", json=CONTA).status_code == 409
        client.cookies.delete("link_choice")


def test_recap_exige_sessao_administrativa(client):
    assert client.put("/admin/api/recap", json={}).status_code in (401, 403)
    assert client.get("/admin/api/recap/semesters").status_code in (401, 403)


def test_historico_confere_a_matricula_do_vinculo_aberto(owner, client, monkeypatch):
    from sigaa_client.private.documents import Documents

    pedidas = []

    async def componentes(_, registration):
        pedidas.append(registration)
        return set()

    monkeypatch.setattr(Documents, "get_completed_subjects", componentes)
    preparar(client)
    entrar(client, "000000002")
    resposta = client.post("/me/transcript/completed-subjects")
    assert resposta.status_code == 200, resposta.text
    assert pedidas == ["000000002"]
