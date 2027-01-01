"""Central da comunidade: conferir, aprovar, editar e excluir o que os alunos enviam."""

import time

import pyotp
import pytest
from sigaa_client import Credentials
from sqlalchemy import func, select

from api import community_limits
from api.core.config import settings
from api.db.models import (
    AdminLog,
    Classroom,
    ClassroomGroup,
    ForumPost,
    MaterialRequest,
    ModerationReview,
    Report,
    Subject,
)
from api.modules.community.review_queue import KINDS

from . import test_admin_security as admin

owner, roles = admin.owner, admin.roles
H = admin.HEADERS
HUB = "/admin/api/community"


@pytest.fixture
def aluno(owner, client, cookies):
    client.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="sintetica123"))
    )
    return client


def novo_post(database, titulo, corpo="Texto de teste do painel"):
    with database.begin() as session:
        post = ForumPost(kind="post", title=titulo, body=corpo, author_key=None)
        session.add(post)
        session.flush()
        return post.id


def lista(client, estado="novo", kind="post", **extra):
    resposta = client.get(
        f"{HUB}/items", params={"kind": kind, "state": estado, **extra}, headers=H
    )
    assert resposta.status_code == 200, resposta.text
    return resposta.json()


def cartao(client, kind="post"):
    dados = client.get(f"{HUB}/overview", headers=H).json()
    return next(c for c in dados["cards"] if c["kind"] == kind)


def titulos(pagina):
    return [item["title"] for item in pagina["items"]]


def test_o_que_foi_enviado_entra_como_novo_e_o_cartao_conta(owner, client, database):
    for n in range(3):
        novo_post(database, f"Post {n}")
    card = cartao(client)
    assert (card["total"], card["novos"], card["aprovados"], card["novos_hoje"]) == (
        3,
        3,
        0,
        3,
    )
    pagina = lista(client)
    assert pagina["total"] == 3
    assert {i["state"] for i in pagina["items"]} == {"novo"}
    assert lista(client, "aprovado")["total"] == 0


def test_aprovar_tira_dos_novos_e_leva_para_aprovados_sem_tirar_do_ar(
    owner, client, database
):
    ids = [novo_post(database, f"Post {n}") for n in range(2)]
    resposta = client.post(
        f"{HUB}/post/approve", json={"ids": [str(ids[0])]}, headers=H
    )
    assert resposta.status_code == 200 and resposta.json() == {"approved": 1}
    assert titulos(lista(client)) == ["Post 1"]
    aprovados = lista(client, "aprovado")
    assert (
        titulos(aprovados) == ["Post 0"]
        and aprovados["items"][0]["state"] == "aprovado"
    )
    assert cartao(client)["novos"] == 1
    with database() as session:
        assert session.get(ForumPost, ids[0]) is not None  # continua publicado
    assert client.post(
        f"{HUB}/post/unapprove", json={"ids": [str(ids[0])]}, headers=H
    ).json() == {"reopened": 1}
    assert lista(client)["total"] == 2


def test_editar_corrige_o_texto_aprova_e_marca_como_editado(owner, client, database):
    post_id = novo_post(database, "Post com dado", "Me liga no 61 99999-0000")
    detalhe = client.get(f"{HUB}/item/post/{post_id}", headers=H).json()
    assert set(detalhe["edit"]) == {"title", "body"}
    assert detalhe["edit"]["body"]["value"] == "Me liga no 61 99999-0000"
    resposta = client.put(
        f"{HUB}/item/post/{post_id}",
        json={
            "fields": {"body": "Texto corrigido pela moderação"},
            "note": "tirei o telefone",
        },
        headers=H,
    )
    assert resposta.status_code == 200 and resposta.json() == {"changed": ["body"]}
    item = lista(client, "aprovado")["items"][0]
    assert (
        item["state"] == "editado"
        and item["detail"] == "Texto corrigido pela moderação"
    )
    assert lista(client)["total"] == 0
    with database() as session:
        log = session.scalars(
            select(AdminLog).where(AdminLog.action == "hub.edit")
        ).one()
        assert "body" in log.detail and "tirei o telefone" in log.detail
        assert "Texto corrigido" not in log.detail  # o texto não vai para o log
    for ruim in (
        {"fields": {"body": "x"}, "note": None, "extra": 1},
        {"fields": {"inexistente": "x"}},
        {"fields": {"body": "Texto corrigido pela moderação"}},
        {"fields": {"title": ""}},
    ):
        assert (
            client.put(f"{HUB}/item/post/{post_id}", json=ruim, headers=H).status_code
            == 422
        )


def test_conteudo_que_muda_depois_de_aprovado_volta_como_alterado(
    owner, client, database
):
    post_id = novo_post(database, "Post estável")
    client.post(f"{HUB}/post/approve", json={"ids": [str(post_id)]}, headers=H)
    assert lista(client, "alterado")["total"] == 0
    with database.begin() as session:
        session.get(ForumPost, post_id).body = "Agora com outro texto"
    alterados = lista(client, "alterado")
    assert alterados["total"] == 1 and alterados["items"][0]["state"] == "alterado"
    assert lista(client, "aprovado")["items"][0]["state"] == "alterado"


def test_resposta_nova_nao_desfaz_a_conferencia_da_publicacao(owner, client, database):
    post_id = novo_post(database, "Post conferido")
    client.post(f"{HUB}/post/approve", json={"ids": [str(post_id)]}, headers=H)
    with database.begin() as session:
        session.get(ForumPost, post_id).reply_count = 3
    assert lista(client, "alterado")["total"] == 0
    assert lista(client, "aprovado")["items"][0]["state"] == "aprovado"


def test_editar_aviso_recusa_o_que_derrubaria_a_lista_publica(owner, client):
    from . import test_lost_items as lost

    aviso = client.post(lost.PATH, json=lost.notice(), headers=lost.headers())
    assert aviso.status_code == 201, aviso.text
    rota = f"{HUB}/item/notice/{aviso.json()['id']}"
    for campos in (
        {"description": "x" * 181},
        {"description": "x"},
        {"other_place": "x" * 200},
    ):
        resposta = client.put(rota, json={"fields": campos}, headers=H)
        assert resposta.status_code == 422, campos
        assert "caracteres" in resposta.json()["detail"]
    certo = client.put(
        rota, json={"fields": {"description": "Azul, com adesivo"}}, headers=H
    )
    assert certo.status_code == 200, certo.text
    publica = client.get(lost.PATH)
    assert publica.status_code == 200
    assert publica.json()["items"][0]["description"] == "Azul, com adesivo"


def test_guia_longo_pode_ser_corrigido_pela_central(owner, client, database):
    from api.db.models import Tutorial

    corpo = "Passo a passo do guia de teste. " * 300
    with database.begin() as session:
        guia = Tutorial(
            title="Guia longo",
            summary="Resumo do guia de teste",
            body=corpo,
            category="outros",
            status="approved",
        )
        session.add(guia)
        session.flush()
        rota = f"{HUB}/item/tutorial/{guia.id}"
    certo = client.put(
        rota, json={"fields": {"title": "Guia revisado", "body": corpo}}, headers=H
    )
    assert certo.status_code == 200, certo.text
    assert certo.json() == {"changed": ["title", "body"]} or certo.json() == {
        "changed": ["title"]
    }
    longo = client.put(rota, json={"fields": {"summary": "x" * 6001}}, headers=H)
    assert longo.status_code == 422 and "6000" in longo.json()["detail"]


def test_salvar_aprovacoes_nao_apaga_o_filtro_de_spam(owner, client):
    config = client.get(f"{HUB}/settings", headers=H).json()
    config["spam"].update(mode="block", blocked_domains=["golpe.com"])
    assert client.put(f"{HUB}/settings", json=config, headers=H).status_code == 200
    salvo = client.put(
        "/admin/api/approvals/settings",
        json={"kinds": {kind: False for kind in KINDS}, "review_hours": 48},
        headers=H,
    )
    assert salvo.status_code == 200, salvo.text
    spam = client.get(f"{HUB}/settings", headers=H).json()["spam"]
    assert (spam["mode"], spam["blocked_domains"]) == ("block", ["golpe.com"])


def test_busca_do_painel_aceita_sigla_curta(owner, client, database):
    novo_post(database, "P1 de cálculo")
    achado = client.get("/admin/api/content/post", params={"q": "P1"}, headers=H)
    assert achado.status_code == 200, achado.text
    assert achado.json()["total"] == 1
    assert client.get("/admin/api/tickets?q=%237", headers=H).status_code == 200


def test_todo_link_do_painel_pode_ser_salvo(owner, client):
    from api.flags import TEXTS

    recusados = [
        chave
        for chave in TEXTS
        if client.put(
            f"/admin/api/texts/{chave}", json={"value": ""}, headers=H
        ).status_code
        == 422
    ]
    assert recusados == []


def test_excluir_pelo_painel_remove_o_conteudo_e_a_conferencia_nao_incomoda(
    owner, client, database
):
    post_id = novo_post(database, "Post indevido")
    client.post(f"{HUB}/post/approve", json={"ids": [str(post_id)]}, headers=H)
    resposta = client.request(
        "DELETE",
        f"/admin/api/content/post/{post_id}",
        json={"reason": "Fere os princípios"},
        headers=H,
    )
    assert resposta.status_code == 204
    assert lista(client, "todos")["total"] == 0 and cartao(client)["total"] == 0
    assert client.get(f"{HUB}/item/post/{post_id}", headers=H).status_code == 404


def test_duas_denuncias_sobem_na_prioridade_e_o_limite_e_ajustavel(
    owner, client, database
):
    comum = novo_post(database, "Comum")
    forte = novo_post(database, "Muito denunciado")
    leve = novo_post(database, "Uma denúncia")
    with database.begin() as session:
        for alvo, vezes in ((forte, 2), (leve, 1)):
            for _ in range(vezes):
                session.add(
                    Report(
                        target_type="post",
                        target_id=alvo,
                        reason="spam",
                        message="parece golpe",
                    )
                )
    assert titulos(lista(client, "prioridade")) == ["Muito denunciado"]
    assert set(titulos(lista(client, "reportado"))) == {
        "Muito denunciado",
        "Uma denúncia",
    }
    # na fila de novos, o forte vem primeiro mesmo sendo mais antigo que "Uma denúncia"
    assert titulos(lista(client))[0] == "Muito denunciado"
    item = lista(client, "prioridade")["items"][0]
    assert item["priority"] and item["reports"] == {
        "open": 2,
        "reasons": {"spam": 2},
        "messages": ["parece golpe", "parece golpe"],
    }
    card = cartao(client)
    assert (card["reportados"], card["prioridade"]) == (2, 1)
    atual = client.get(f"{HUB}/settings", headers=H).json()
    atual["hub"]["strong_reports"] = 1
    assert client.put(f"{HUB}/settings", json=atual, headers=H).status_code == 200
    assert set(titulos(lista(client, "prioridade"))) == {
        "Muito denunciado",
        "Uma denúncia",
    }
    assert comum not in {None}


def test_filtro_de_spam_sinaliza_explica_e_so_segura_ou_recusa_se_ligado(
    owner, client, database, aluno
):
    golpe = "GANHE DINHEIRO rápido! Clique aqui: http://bit.ly/abc http://x.xyz/y http://z.top/w renda extra"
    ok = client.post(
        "/forum", json={"kind": "duvida", "title": "Promoção", "body": golpe}
    )
    assert ok.status_code == 201, ok.text  # padrão: só sinaliza, o comportamento antigo
    suspeitos = lista(client, "suspeito")
    assert titulos(suspeitos) == ["Promoção"]
    razoes = " ".join(suspeitos["items"][0]["spam"]["reasons"])
    assert "encurtado" in razoes and "propaganda" in razoes
    assert suspeitos["items"][0]["spam"]["level"] == "alto"
    limpo = client.post(
        "/forum",
        json={
            "kind": "duvida",
            "title": "Prazo",
            "body": "Alguém sabe o prazo da matrícula?",
        },
    )
    assert limpo.status_code == 201
    assert titulos(lista(client, "suspeito")) == ["Promoção"]

    config = client.get(f"{HUB}/settings", headers=H).json()
    config["spam"]["mode"] = "hold"
    assert client.put(f"{HUB}/settings", json=config, headers=H).status_code == 200
    seguro = client.post(
        "/forum",
        json={"kind": "duvida", "title": "Outra promoção", "body": golpe + " 2"},
    )
    assert seguro.status_code == 202, seguro.text
    assert client.get("/admin/api/approvals", headers=H).json()["total"] == 1
    pendentes = lista(client, "pendente")
    assert pendentes["total"] == 1 and pendentes["items"][0]["pending"] is True

    config["spam"]["mode"] = "block"
    client.put(f"{HUB}/settings", json=config, headers=H)
    recusado = client.post(
        "/forum", json={"kind": "duvida", "title": "Terceira", "body": golpe + " 3"}
    )
    assert recusado.status_code == 422 and "spam" in recusado.json()["detail"]
    passa = client.post(
        "/forum",
        json={
            "kind": "duvida",
            "title": "Normal",
            "body": "Dúvida honesta sobre o horário",
        },
    )
    assert passa.status_code == 201


def test_dominio_bloqueado_e_recusado_e_o_teste_do_filtro_nao_salva(owner, client):
    config = client.get(f"{HUB}/settings", headers=H).json()
    config["spam"].update(mode="block", blocked_domains=["https://www.golpe.com/x"])
    resposta = client.put(f"{HUB}/settings", json=config, headers=H)
    assert resposta.status_code == 200
    assert resposta.json()["spam"]["blocked_domains"] == ["golpe.com"]
    teste = client.post(
        f"{HUB}/spam/test", json={"text": "veja www.golpe.com/oferta"}, headers=H
    ).json()
    assert teste["blocked"] and teste["score"] == 100 and "recusado" in teste["action"]
    # o envio de verdade recusa o domínio em qualquer modo ligado; o teste diz o mesmo
    for modo in ("mark", "hold"):
        resultado = client.post(
            f"{HUB}/spam/test",
            json={"text": "veja golpe.com", "spam": {**config["spam"], "mode": modo}},
            headers=H,
        ).json()
        assert "recusado" in resultado["action"], modo
    simulado = client.post(
        f"{HUB}/spam/test",
        json={"text": "oi, tudo bem?", "spam": {**config["spam"], "mode": "off"}},
        headers=H,
    ).json()
    assert simulado["score"] == 0 and "desligado" in simulado["action"]
    assert (
        client.put(
            f"{HUB}/settings",
            json={
                **config,
                "spam": {**config["spam"], "blocked_domains": ["sem-ponto"]},
            },
            headers=H,
        ).status_code
        == 422
    )


def test_so_quem_configura_muda_as_regras_e_moderador_so_confere(roles, database):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    post_id = novo_post(database, "Post")
    assert client.get(f"{HUB}/overview", headers=H).status_code == 200
    assert (
        client.post(
            f"{HUB}/post/approve", json={"ids": [str(post_id)]}, headers=H
        ).status_code
        == 200
    )
    atual = client.get(f"{HUB}/settings", headers=H).json()
    assert client.put(f"{HUB}/settings", json=atual, headers=H).status_code == 403
    assert (
        client.put(f"{HUB}/approval/post", json={"on": True}, headers=H).status_code
        == 403
    )
    assert (
        client.put(f"{HUB}/quotas", json={"overrides": {}}, headers=H).status_code
        == 403
    )
    assert client.get(f"{HUB}/reset", headers=H).status_code == 403
    assert (
        client.post(
            f"{HUB}/reset",
            json={"confirm": "ZERAR COMUNIDADE", "code": "123456"},
            headers=H,
        ).status_code
        == 403
    )


def test_ligar_a_aprovacao_pelo_cartao_segura_os_proximos_envios(owner, client, aluno):
    assert cartao(client, "post")["approval"] is False
    assert client.put(f"{HUB}/approval/post", json={"on": True}, headers=H).json() == {
        "on": True
    }
    assert cartao(client, "post")["approval"] is True
    assert (
        client.put(
            f"{HUB}/approval/material_request", json={"on": True}, headers=H
        ).status_code
        == 422
    )
    held = client.post(
        "/forum",
        json={"kind": "duvida", "title": "Espera", "body": "Aguardando aprovação"},
    )
    assert held.status_code == 202
    card = cartao(client)
    assert card["pendentes"] == 1
    item = lista(client, "pendente")["items"][0]
    assert item["state"] == "pendente" and item["title"] == "Espera"
    # aprovar continua sendo pela fila existente, que o painel novo reaproveita
    assert (
        client.post(
            "/admin/api/approvals",
            json={"action": "approve", "ids": [item["id"]]},
            headers=H,
        ).status_code
        == 200
    )
    assert lista(client)["total"] == 1


def test_limites_de_criacao_aparecem_no_painel_e_valem_na_hora(owner, client, aluno):
    quotas = client.get(f"{HUB}/quotas", headers=H).json()["quotas"]
    forum = next(q for q in quotas if q["group"] == "forum" and q["default_hour"] == 40)
    assert forum["hour"] == 40 and forum["day"] == 80 and not forum["custom"]
    assert {q["group"] for q in quotas} >= {
        "forum",
        "lost-items",
        "reviews",
        "groups",
        "materials",
    }
    corpo = {"overrides": {forum["key"]: {"hour": 1, "day": 0}}}
    assert client.put(f"{HUB}/quotas", json=corpo, headers=H).status_code == 200
    try:
        assert (
            client.post(
                "/forum",
                json={
                    "kind": "duvida",
                    "title": "Primeira dúvida",
                    "body": "primeiro corpo",
                },
            ).status_code
            == 201
        )
        assert (
            client.post(
                "/forum",
                json={
                    "kind": "duvida",
                    "title": "Segunda dúvida",
                    "body": "segundo corpo",
                },
            ).status_code
            == 429
        )
    finally:
        client.put(f"{HUB}/quotas", json={"overrides": {}}, headers=H)
        community_limits.forget_cached_quotas()
    for ruim in (
        {"overrides": {"nao-existe:1": {"hour": 1, "day": 1}}},
        {"overrides": {forum["key"]: {"hour": 0, "day": 1}}},
        {"overrides": {forum["key"]: {"hour": 1, "day": 1, "x": 1}}},
    ):
        assert client.put(f"{HUB}/quotas", json=ruim, headers=H).status_code == 422


def test_teto_diario_segura_quem_insiste_mesmo_respeitando_a_hora(owner, client, aluno):
    quotas = client.get(f"{HUB}/quotas", headers=H).json()["quotas"]
    forum = next(q for q in quotas if q["group"] == "forum" and q["default_hour"] == 40)
    client.put(
        f"{HUB}/quotas",
        json={"overrides": {forum["key"]: {"hour": 50, "day": 2}}},
        headers=H,
    )
    try:
        codigos = [
            client.post(
                "/forum",
                json={
                    "kind": "duvida",
                    "title": f"Dúvida número {n}",
                    "body": f"corpo do envio {n}",
                },
            ).status_code
            for n in range(3)
        ]
        assert codigos == [201, 201, 429]
    finally:
        client.put(f"{HUB}/quotas", json={"overrides": {}}, headers=H)
        community_limits.forget_cached_quotas()


def test_zerar_apaga_so_o_conteudo_da_comunidade_e_exige_a_frase(
    owner, client, database, monkeypatch, tmp_path
):
    monkeypatch.setattr(settings, "public_url", "http://127.0.0.1:8000")
    monkeypatch.setattr(settings, "materials_dir", str(tmp_path))
    novo_post(database, "Teste 1")
    novo_post(database, "Teste 2")
    with database.begin() as session:
        post = session.scalars(select(ForumPost)).first()
        session.add(Report(target_type="post", target_id=post.id, reason="spam"))
    client.post(f"{HUB}/post/approve", json={"ids": [str(post.id)]}, headers=H)
    with database() as session:
        turmas = session.scalar(select(func.count()).select_from(Classroom))
    previa = client.get(f"{HUB}/reset", headers=H).json()
    assert previa["available"] and previa["phrase"] == "ZERAR COMUNIDADE"
    assert {t["label"]: t["count"] for t in previa["tables"]}["Dúvidas e posts"] == 2
    assert (
        client.post(
            f"{HUB}/reset", json={"confirm": "zerar", "code": "123456"}, headers=H
        ).status_code
        == 422
    )
    # o código da janela atual já foi usado no cadastro do MFA; vale o da próxima
    codigo = pyotp.TOTP(owner["secret"]).at(time.time() + 30)
    errado = client.post(
        f"{HUB}/reset",
        json={"confirm": "ZERAR COMUNIDADE", "code": "000000"},
        headers=H,
    )
    assert errado.status_code == 401
    resposta = client.post(
        f"{HUB}/reset", json={"confirm": "ZERAR COMUNIDADE", "code": codigo}, headers=H
    )
    # o mesmo código não vale duas vezes
    assert (
        client.post(
            f"{HUB}/reset",
            json={"confirm": "ZERAR COMUNIDADE", "code": codigo},
            headers=H,
        ).status_code
        == 401
    )
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["removed"]["Dúvidas e posts"] == 2
    with database() as session:
        for modelo in (ForumPost, Report, ModerationReview):
            assert session.scalar(select(func.count()).select_from(modelo)) == 0
        assert session.scalar(select(func.count()).select_from(Classroom)) == turmas
        assert (
            session.scalar(
                select(func.count())
                .select_from(AdminLog)
                .where(AdminLog.action == "community.reset")
            )
            == 1
        )


def test_zerar_recusa_fora_do_ambiente_local(owner, client, monkeypatch):
    monkeypatch.setattr(
        "api.modules.admin.community_hub._unavailable", lambda: "produção"
    )
    assert client.get(f"{HUB}/reset", headers=H).json()["available"] is False
    assert (
        client.post(
            f"{HUB}/reset",
            json={"confirm": "ZERAR COMUNIDADE", "code": "123456"},
            headers=H,
        ).status_code
        == 404
    )


def test_cada_tipo_tem_cartao_e_lista(owner, client):
    dados = client.get(f"{HUB}/overview", headers=H).json()
    assert [c["kind"] for c in dados["cards"]] == [
        "review",
        "post",
        "reply",
        "material",
        "notice",
        "group",
        "tutorial",
        "material_request",
    ]
    assert set(KINDS) >= {"forum_post", "review", "material"}
    for card in dados["cards"]:
        for estado in (
            "novo",
            "pendente",
            "prioridade",
            "reportado",
            "suspeito",
            "aprovado",
            "alterado",
            "todos",
        ):
            assert lista(client, estado, kind=card["kind"])["total"] == 0, (
                card["kind"],
                estado,
            )


def test_serie_diaria_e_dispensar_denuncias(owner, client, database):
    forte = novo_post(database, "Denunciado sem motivo")
    novo_post(database, "Outro")
    with database.begin() as session:
        for _ in range(2):
            session.add(Report(target_type="post", target_id=forte, reason="spam"))
    serie = cartao(client)["serie"]
    assert (len(serie), serie) == (14, [0] * 13 + [2])
    resposta = client.post(
        f"{HUB}/post/dismiss-reports",
        json={"ids": [str(forte)], "reason": "Sem fundamento"},
        headers=H,
    )
    assert resposta.json() == {"dismissed": 2}
    assert lista(client, "reportado")["total"] == 0
    assert client.get(f"{HUB}/item/post/{forte}", headers=H).status_code == 200
    ruim = {"ids": [str(forte)], "reason": "x"}
    assert (
        client.post(f"{HUB}/post/dismiss-reports", json=ruim, headers=H).status_code
        == 422
    )


def test_rajada_por_minuto_freia_antes_do_limite_da_hora(owner, client, aluno):
    dados = client.get(f"{HUB}/quotas", headers=H).json()
    assert dados["burst_per_minute"] == 20
    client.put(
        f"{HUB}/quotas", json={"overrides": {}, "burst_per_minute": 2}, headers=H
    )
    try:
        codigos = [
            client.post(
                "/forum",
                json={
                    "kind": "duvida",
                    "title": f"Rajada número {n}",
                    "body": f"texto da rajada {n}",
                },
            ).status_code
            for n in range(3)
        ]
        assert codigos == [201, 201, 429]
    finally:
        client.put(f"{HUB}/quotas", json={"overrides": {}}, headers=H)
        community_limits.forget_cached_quotas()
    assert (
        client.put(
            f"{HUB}/quotas", json={"overrides": {}, "burst_per_minute": -1}, headers=H
        ).status_code
        == 422
    )


def test_extensao_perigosa_no_nome_e_sinalizada_e_configuravel(owner, client, aluno):
    client.post(
        "/forum",
        json={
            "kind": "duvida",
            "title": "Veja o boleto",
            "body": "baixe boleto.pdf.exe agora",
        },
    )
    achado = lista(client, "suspeito")
    assert titulos(achado) == ["Veja o boleto"]
    assert any("perigoso" in r for r in achado["items"][0]["spam"]["reasons"])
    config = client.get(f"{HUB}/settings", headers=H).json()
    config["spam"]["blocked_extensions"] = [".exe", "BAT"]
    salvo = client.put(f"{HUB}/settings", json=config, headers=H).json()
    assert salvo["spam"]["blocked_extensions"] == ["bat", "exe"]
    config["spam"]["blocked_extensions"] = ["não válido"]
    assert client.put(f"{HUB}/settings", json=config, headers=H).status_code == 422


def test_link_de_grupo_editado_segue_a_regra_da_plataforma(owner, client, database):
    with database.begin() as session:
        session.add(Subject(code="FGA0030", name="Matéria de teste"))
        session.flush()
        turma = Classroom(subject_code="FGA0030", semester="2026.2", number="02")
        session.add(turma)
        session.flush()
        grupo = ClassroomGroup(
            classroom_id=turma.id,
            position=0,
            platform="telegram",
            url="https://t.me/turma",
        )
        session.add(grupo)
        session.flush()
        grupo_id = grupo.id

    def editar(**campos):
        return client.put(
            f"{HUB}/item/group/{grupo_id}", json={"fields": campos}, headers=H
        )

    for link in (
        "https://exemplo.com/golpe",
        "https://t.me.exemplo.com/turma",
        "http://t.me/turma",
    ):
        assert editar(url=link).status_code == 422, link
    assert editar(url="https://t.me/turma_nova").status_code == 200
    with database() as session:
        assert session.get(ClassroomGroup, grupo_id).url == "https://t.me/turma_nova"


def test_detalhe_nunca_mostra_a_chave_anonima_de_quem_enviou(owner, client, database):
    with database.begin() as session:
        session.add(Subject(code="FGA0030", name="Matéria de teste"))
        session.flush()
        pedido = MaterialRequest(
            subject_code="FGA0030", kind="lista", requester_key="segredo-de-autoria"
        )
        session.add(pedido)
        session.flush()
        pedido_id = pedido.id
    resposta = client.get(f"/admin/api/content/material_request/{pedido_id}", headers=H)
    assert resposta.status_code == 200, resposta.text
    assert resposta.json()["subject_code"] == "FGA0030"
    assert "segredo-de-autoria" not in resposta.text
