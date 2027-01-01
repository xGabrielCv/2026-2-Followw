"""Aprovação prévia: o envio retido não aparece para ninguém até o administrador aprovar."""

import pytest
from sigaa_client import Credentials
from sqlalchemy import select, text

from api.db.models import PendingSubmission, ProfessorReview, Tutorial
from api.modules.community.review_queue import KINDS, review_time

from . import test_admin_security as admin
from . import test_lost_items as lost
from . import test_materials as materials
from .test_lost_items import notice

owner, roles = admin.owner, admin.roles
materia = materials.materia
SETTINGS = "/admin/api/approvals/settings"
QUEUE = "/admin/api/approvals"


@pytest.fixture
def aluno(owner, client, cookies):
    client.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="sintetica123"))
    )
    return client


def configurar(client, *kinds, **extra):
    body = {"kinds": {kind: kind in kinds for kind in KINDS}, **extra}
    response = client.put(SETTINGS, json=body, headers=admin.HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def fila(client, **params):
    response = client.get(QUEUE, params=params, headers=admin.HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def decidir(client, action, *ids):
    return client.post(
        QUEUE, json={"action": action, "ids": list(ids)}, headers=admin.HEADERS
    )


def publicacao(**extra):
    return {
        "kind": "duvida",
        "title": "Pergunta sobre a matrícula",
        "body": "Alguém sabe o prazo?",
        **extra,
    }


def test_prazo_do_aviso_acompanha_a_configuracao(aluno):
    assert review_time(24) == "1 dia"
    assert review_time(72) == "3 dias"
    assert review_time(1) == "1 hora"
    assert review_time(36) == "36 horas"
    inicial = aluno.get(SETTINGS, headers=admin.HEADERS).json()
    assert {item["kind"] for item in inicial["kinds"] if item["held"]} == {"tutorial"}
    configurar(aluno, "forum_post", review_hours=72)
    response = aluno.post("/forum", json=publicacao())
    assert response.status_code == 202, response.text
    assert response.json()["review_time"] == "3 dias"
    assert response.headers["X-Followw-Review-Time"] == "3 dias"


def test_auditoria_das_regras_mostra_toda_opcao_sem_expor_palavras(aluno):
    def ultima():
        rows = aluno.get(
            "/admin/api/log",
            params={"action": "moderation.settings"},
            headers=admin.HEADERS,
        ).json()["items"]
        return rows[0]["detail"]

    configurar(aluno, "review", "tutorial")
    antes = ultima()
    assert "aprovação: Avaliações de docentes, Guias" in antes
    assert "dados bloqueados: CPF, matrícula, e-mail, telefone" in antes
    assert "links: não seguram" in antes
    # opções que mudavam sem deixar rastro
    for mudanca, trecho in (
        ({"hold_links": True}, "links: seguram para aprovação"),
        ({"blocked_terms": ["palavra secreta"]}, "palavras bloqueadas: 1"),
        ({"expire_days": 15}, "apaga o que passar de 15 dias na fila"),
        ({"max_pending_per_kind": 40}, "fila até 40 por tipo"),
        ({"personal_data": {"scan_files": False}}, "texto dos materiais: não lido"),
        ({"personal_data": {"allow_unb_email": False}}, "e-mail @unb.br bloqueado"),
        ({"personal_data": {"exceptions": ["23106.012345"]}}, "exceções: 1"),
    ):
        configurar(aluno, "review", "tutorial", **mudanca)
        assert trecho in ultima()
        assert trecho not in antes
        assert "secreta" not in ultima() and "23106" not in ultima()


def test_publicacao_retida_so_aparece_depois_de_aprovada(aluno, database):
    configurar(aluno, "forum_post")
    response = aluno.post("/forum", json=publicacao())
    assert response.status_code == 202, response.text
    post_id = response.headers["X-Created-Id"]
    assert aluno.get("/forum").json()["total"] == 0
    assert aluno.get(f"/forum/{post_id}").status_code == 404
    assert aluno.post("/forum", json=publicacao()).status_code == 409

    with database() as session:
        bruto = session.execute(
            text("SELECT payload FROM pending_submissions")
        ).scalar()
    assert "matrícula" not in bruto, "o conteúdo em análise fica cifrado no banco"

    pagina = fila(aluno)
    assert pagina["counts"]["forum_post"] == 1
    item = pagina["items"][0]
    assert (item["id"], item["title"]) == (post_id, "Pergunta sobre a matrícula")
    assert fila(aluno, q="prazo")["total"] == 1
    assert fila(aluno, q="inexistente")["total"] == 0

    assert decidir(aluno, "approve", post_id).status_code == 200
    assert aluno.get("/forum").json()["total"] == 1
    assert decidir(aluno, "approve", post_id).status_code == 409
    # a chave guardada no navegador continua valendo para quem publicou
    assert aluno.delete(f"/forum/{post_id}").status_code == 204


def test_resposta_retida_e_recusada_nao_sobe(aluno):
    configurar(aluno, "forum_reply")
    post_id = aluno.post("/forum", json=publicacao()).json()["id"]
    response = aluno.post(f"/forum/{post_id}/replies", json={"body": "Vai até sexta."})
    assert response.status_code == 202, response.text
    reply_id = response.json()["id"]
    assert aluno.get(f"/forum/{post_id}").json()["replies"] == []
    assert decidir(aluno, "reject", reply_id).status_code == 200
    assert aluno.get(f"/forum/{post_id}").json()["replies"] == []
    assert fila(aluno)["total"] == 0

    nova = aluno.post(f"/forum/{post_id}/replies", json={"body": "Vai até sábado."})
    assert decidir(aluno, "approve", nova.json()["id"]).status_code == 200
    post = aluno.get(f"/forum/{post_id}").json()
    assert [r["body"] for r in post["replies"]] == ["Vai até sábado."]
    assert post["reply_count"] == 1


def test_grupo_da_turma_espera_aprovacao_mas_remover_e_imediato(aluno, materia):
    configurar(aluno, "class_group")
    url = "/groups/FGA0030/2026.2/02"
    link = {"platform": "telegram", "url": "https://t.me/turma"}
    response = aluno.put(url, json={"groups": [link]})
    assert response.status_code == 202, response.text
    assert aluno.get(url).json()["groups"] == []
    item = fila(aluno)["items"][0]
    assert "https://t.me/turma" in item["detail"]
    assert decidir(aluno, "approve", item["id"]).status_code == 200
    assert [g["url"] for g in aluno.get(url).json()["groups"]] == [link["url"]]
    assert aluno.put(url, json={"groups": []}).status_code == 200


def test_material_retido_nao_baixa_e_recusado_apaga_o_arquivo(aluno, materia):
    configurar(aluno, "material")
    response = materials._enviar(aluno, materials._png())
    assert response.status_code == 202, response.text
    item_id = response.json()["id"]
    pasta = materia
    assert aluno.get(f"{materials.URL}/{item_id}").status_code == 404
    assert aluno.get(materials.URL).json()["items"] == []
    item = fila(aluno)["items"][0]
    assert item["file"]["mime"] == "image/png"
    arquivo = aluno.get(f"{QUEUE}/{item_id}/file", headers=admin.HEADERS)
    assert arquivo.status_code == 200 and arquivo.content[:4] == b"\x89PNG"
    assert materials._enviar(aluno, materials._png()).status_code == 409

    assert decidir(aluno, "reject", item_id).status_code == 200
    assert not [p for p in pasta.rglob("*") if p.is_file()]

    novo = materials._enviar(aluno, materials._png()).json()["id"]
    assert decidir(aluno, "approve", novo).status_code == 200
    assert aluno.get(f"{materials.URL}/{novo}").status_code == 200


def test_achado_retido_so_entra_no_mural_depois_de_aprovado(aluno):
    body = notice()
    configurar(aluno, "lost_item")
    response = aluno.post("/lost-items", json=body)
    assert response.status_code == 202, response.text
    item_id = response.json()["id"]
    assert aluno.get("/lost-items").json()["items"] == []
    assert decidir(aluno, "approve", item_id).status_code == 200
    assert [n["id"] for n in aluno.get("/lost-items").json()["items"]] == [item_id]


def test_guia_publica_na_hora_quando_a_aprovacao_esta_desligada(aluno, database):
    configurar(aluno)
    guia = {
        "title": "Como pedir trancamento",
        "summary": "Passo a passo para o trancamento.",
        "body": "Abra o SIGAA e siga o menu de ensino até a solicitação de trancamento.",
        "category": "matricula",
    }
    response = aluno.post("/tutorials", json=guia)
    assert response.status_code == 201, response.text
    assert response.json()["status"] == "approved"
    assert "X-Followw-Review-Time" not in response.headers

    configurar(aluno, "tutorial")
    retido = aluno.post("/tutorials", json=guia | {"title": "Outro guia de teste"})
    assert retido.json()["status"] == "pending"
    assert retido.headers["X-Followw-Review-Time"] == "1 dia"
    pendente = fila(aluno, kind="tutorial")
    assert pendente["total"] == 1
    # o painel mostra o nome que o aluno vê, não o código guardado
    assert pendente["items"][0]["fields"] == {
        "categoria": {"matricula": "Matrícula", "sigaa": "SIGAA"}[guia["category"]]
    }
    assert decidir(aluno, "approve", retido.json()["id"]).status_code == 200
    with database() as session:
        assert {g.status for g in session.scalars(select(Tutorial))} == {"approved"}


def test_palavra_bloqueada_e_link_retem_mesmo_com_publicacao_direta(aluno):
    configurar(aluno, blocked_terms=["gabarito"], hold_links=True)
    assert aluno.post("/forum", json=publicacao()).status_code == 201
    assert (
        aluno.post(
            "/forum", json=publicacao(title="Vendo o GABARITO da prova")
        ).status_code
        == 202
    )
    assert (
        aluno.post(
            "/forum", json=publicacao(body="Veja em https://exemplo.com/x")
        ).status_code
        == 202
    )
    assert fila(aluno)["total"] == 2


def test_avaliacao_retida_pode_ser_corrigida_e_apagada_por_quem_enviou(aluno, database):
    from api.db.models import Professor

    configurar(aluno, "review")
    with database.begin() as session:
        docente = Professor(siape=1234567, name="Docente de Teste")
        session.add(docente)
    token = "c" * 64
    body = {"siape": 1234567, "credential": token, "rating": 40, "comment": "Antes"}
    response = aluno.post("/reviews", json=body)
    assert response.status_code == 202, response.text
    review_id = response.json()["id"]
    header = {"X-Review-Token": token}
    corrigida = aluno.put(
        f"/reviews/{review_id}",
        json={"rating": 90, "comment": "Depois"},
        headers=header,
    )
    assert corrigida.status_code == 202, corrigida.text
    item = fila(aluno)["items"][0]
    assert (item["detail"], item["title"]) == ("Depois", "Nota 90 · Docente de Teste")
    assert aluno.delete(f"/reviews/{review_id}", headers=header).status_code == 204
    assert fila(aluno)["total"] == 0
    with database() as session:
        assert session.scalars(select(ProfessorReview)).all() == []

    novo = aluno.post("/reviews", json=body).json()["id"]
    assert decidir(aluno, "approve", novo).status_code == 200
    # editar o que já está no ar também passa pela fila; a versão antiga continua visível
    edicao = aluno.put(
        f"/reviews/{novo}", json={"rating": 10, "comment": "Nova"}, headers=header
    )
    assert edicao.status_code == 202
    with database() as session:
        assert session.scalar(select(ProfessorReview.rating)) == 40
    assert decidir(aluno, "approve", edicao.json()["id"]).status_code == 200
    with database() as session:
        assert session.scalar(select(ProfessorReview.rating)) == 10
        assert session.scalars(select(PendingSubmission)).all() == []


def test_quem_aprova_le_todo_o_texto_livre_da_avaliacao(aluno, database):
    from api.db.models import Professor

    configurar(aluno, "review")
    with database.begin() as session:
        session.add(Professor(siape=1234567, name="Docente de Teste"))
    enviada = aluno.post(
        "/reviews",
        json={
            "siape": 1234567,
            "credential": "c" * 64,
            "rating": 40,
            "comment": "Comentário principal",
            "tips": "Estude pelas listas",
            "assessment_notes": "Duas provas e um projeto",
            "would_retake": "nao",
            "assessment_types": ["prova", "projeto"],
            "tags": ["aulas_dinamicas"],
            "criteria": {"clarity": 4, "difficulty": 5},
        },
    )
    assert enviada.status_code == 202, enviada.text
    item = fila(aluno)["items"][0]
    for texto in (
        "Comentário principal",
        "Estude pelas listas",
        "Duas provas e um projeto",
    ):
        assert texto in item["detail"]
    assert item["fields"] == {
        "cursaria de novo": "Não",
        "avaliações": "Provas, Projeto",
        "marcas": "Aulas dinâmicas",
        "clareza": "4",
        "dificuldade": "5",
    }


def test_edicao_direta_descarta_a_antiga_que_esperava_aprovacao(aluno, database):
    from api.db.models import Professor

    with database.begin() as session:
        session.add(Professor(siape=1234567, name="Docente de Teste"))
    configurar(aluno, hold_links=True)
    token = "c" * 64
    header = {"X-Review-Token": token}
    criada = aluno.post(
        "/reviews",
        json={"siape": 1234567, "credential": token, "rating": 40, "comment": "Antes"},
    )
    assert criada.status_code == 201, criada.text
    rota = f"/reviews/{criada.json()['review']['id']}"
    retida = aluno.put(
        rota, json={"rating": 10, "comment": "Veja https://x.com"}, headers=header
    )
    assert retida.status_code == 202
    assert fila(aluno)["total"] == 1
    direta = aluno.put(rota, json={"rating": 90, "comment": "Depois"}, headers=header)
    assert direta.status_code == 200, direta.text
    assert fila(aluno)["total"] == 0
    with database() as session:
        assert session.scalar(select(ProfessorReview.rating)) == 90


def test_novo_destino_do_achado_descarta_o_que_esperava_aprovacao(owner, client):
    aluno = client
    aviso = aluno.post(lost.PATH, json=notice(), headers=lost.headers())
    assert aviso.status_code == 201, aviso.text
    rota = f"{lost.PATH}/{aviso.json()['id']}"

    def renovar(**campos):
        from api.modules.community.permissions import issue_permission

        return aluno.patch(
            rota,
            json={"action": "renew", **campos},
            headers={
                "X-Followw-Author": "b" * 64,
                "X-Followw-Permit": issue_permission("PATCH", rota),
            },
        )

    configurar(aluno, blocked_terms=["quiosque"])
    retida = renovar(
        handoff="other", other_handoff="Quiosque azul", privacy_confirmed=True
    )
    assert retida.status_code == 202, retida.text
    # renovar sem trocar o destino não mexe no que espera
    assert renovar().status_code == 200
    assert fila(aluno)["total"] == 1
    assert renovar(handoff="portaria").status_code == 200
    assert fila(aluno)["total"] == 0


def test_apagar_o_conteudo_leva_junto_o_que_esperava_aprovacao(aluno, materia):
    """Apagar é apagar: o texto novo que ainda esperava aprovação não fica no banco."""
    # material com título novo na fila
    envio = materials._enviar(aluno, materials._png())
    assert envio.status_code == 201, envio.text
    rota = f"{materials.URL}/{envio.json()['id']}"
    configurar(aluno, "material")
    dados = {"title": "Título novo", "kind": "prova", "semester": "2026.2"}
    assert aluno.patch(rota, json=dados).status_code == 202
    assert fila(aluno)["total"] == 1
    assert aluno.delete(rota).status_code == 204
    assert fila(aluno)["total"] == 0

    # publicação com resposta na fila
    configurar(aluno, "forum_reply")
    post_id = aluno.post("/forum", json=publicacao()).json()["id"]
    resposta = aluno.post(f"/forum/{post_id}/replies", json={"body": "Vai até sexta."})
    assert resposta.status_code == 202
    assert aluno.delete(f"/forum/{post_id}").status_code == 204
    assert fila(aluno)["total"] == 0


def test_apagar_o_achado_leva_junto_o_destino_que_esperava(owner, client):
    from api.modules.community.permissions import issue_permission

    aluno = client
    aviso = aluno.post(lost.PATH, json=notice(), headers=lost.headers())
    assert aviso.status_code == 201, aviso.text
    rota = f"{lost.PATH}/{aviso.json()['id']}"
    configurar(aluno, blocked_terms=["quiosque"])
    troca = aluno.patch(
        rota,
        json={
            "action": "renew",
            "handoff": "other",
            "other_handoff": "Quiosque azul",
            "privacy_confirmed": True,
        },
        headers={
            "X-Followw-Author": "b" * 64,
            "X-Followw-Permit": issue_permission("PATCH", rota),
        },
    )
    assert troca.status_code == 202, troca.text
    assert fila(aluno)["total"] == 1
    assert aluno.delete(rota, headers=lost.headers(rota)).status_code == 204
    assert fila(aluno)["total"] == 0


def test_moderacao_que_apaga_tambem_limpa_a_edicao_em_espera(aluno, database):
    from api.db.models import Professor

    with database.begin() as session:
        session.add(Professor(siape=1234567, name="Docente de Teste"))
    token = "c" * 64
    criada = aluno.post(
        "/reviews",
        json={"siape": 1234567, "credential": token, "rating": 40, "comment": "Antes"},
    )
    review_id = criada.json()["review"]["id"]
    configurar(aluno, "review")
    editada = aluno.put(
        f"/reviews/{review_id}",
        json={"rating": 10, "comment": "Depois"},
        headers={"X-Review-Token": token},
    )
    assert editada.status_code == 202
    assert fila(aluno)["total"] == 1
    apagada = aluno.delete(
        f"/admin/api/content/review/{review_id}", headers=admin.HEADERS
    )
    assert apagada.status_code in {200, 204}, apagada.text
    assert fila(aluno)["total"] == 0


def test_moderador_decide_mas_nao_muda_a_configuracao(roles, client):
    _, sessoes, _ = roles
    client.cookies.clear()
    client.cookies.update(sessoes["moderator"])
    assert client.get(SETTINGS, headers=admin.HEADERS).status_code == 200
    assert client.put(SETTINGS, json={}, headers=admin.HEADERS).status_code == 403
    assert client.get(QUEUE, headers=admin.HEADERS).status_code == 200
    client.cookies.clear()
    assert client.get(QUEUE, headers=admin.HEADERS).status_code == 401


def test_publicacao_com_dado_pessoal_nao_e_guardada(aluno):
    """Regra de privacidade: nada que identifique alguém chega ao banco."""
    post = aluno.post(
        "/forum",
        json={
            "kind": "duvida",
            "title": "Dúvida sintética",
            "body": "Minha matrícula é 251000000, alguém ajuda?",
        },
    )
    assert post.status_code == 422
    assert "matrícula" in post.json()["detail"]
    assert aluno.get("/forum").json()["total"] == 0


def test_painel_desliga_o_bloqueio_de_dados_pessoais(aluno):
    body = publicacao(body="Escreva para fulano@gmail.com")
    assert aluno.post("/forum", json=body).status_code == 422
    salvo = configurar(aluno, personal_data={"email": False})
    assert salvo["personal_data"]["email"] is False
    assert salvo["personal_data"]["cpf"] is True
    assert aluno.post("/forum", json=body).status_code == 201
    configurar(aluno, personal_data={"enabled": False})
    outra = publicacao(title="Outra pergunta", body="Matrícula 251000000")
    assert aluno.post("/forum", json=outra).status_code == 201


def test_texto_dentro_do_material_tambem_e_conferido(aluno, materia):
    def enviar(conteudo):
        return materials._enviar(aluno, conteudo.encode(), name="notas.txt")

    recusado = enviar("Nome e Matrícula: 19/0012345\nQuestão 1")
    assert recusado.status_code == 422, recusado.text
    assert "de dentro do arquivo" in recusado.json()["detail"]
    assert recusado.json()["personal_data"]["formats"] == ["reg_labeled"]
    # números soltos de uma prova não barram
    assert enviar("Calcule 251000000 + 12345678909").status_code == 201
    configurar(aluno, personal_data={"scan_files": False})
    assert enviar("Matrícula: 19/0012345, segunda via").status_code == 201


def test_achado_e_perdido_tambem_avisa_o_que_encontrou(client):
    corpo = lost.notice(
        item="Outro objeto", other_item="cpf 123.456.789-09", privacy_confirmed=True
    )
    resposta = client.post(lost.PATH, json=corpo, headers=lost.headers())
    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["personal_data"]["types"] == ["cpf"]
    # a regra própria dos achados continua valendo para o que o filtro não cobre
    corpo = lost.notice(
        item="Outro objeto", other_item="meu nome na tampa", privacy_confirmed=True
    )
    resposta = client.post(lost.PATH, json=corpo, headers=lost.headers())
    assert resposta.status_code == 422
    assert "personal_data" not in resposta.json()


def test_limite_de_fila_paginacao_e_edicao_retida_validam_dados_pessoais(
    aluno, database
):
    from api.db.models import Professor

    with database.begin() as session:
        session.add(Professor(siape=7654321, name="Docente Fila"))

    configurar(aluno, "review", max_pending_per_kind=20)
    assert (
        aluno.get(SETTINGS, headers=admin.HEADERS).json()["max_pending_per_kind"] == 20
    )

    token = "d" * 64
    criada = aluno.post(
        "/reviews",
        json={
            "siape": 7654321,
            "credential": token,
            "rating": 75,
            "comment": "Boa didatica",
        },
    )
    assert criada.status_code == 202
    review_id = criada.json()["id"]

    # Editar envio retido nao pode burlar filtro de dados pessoais
    burla = aluno.put(
        f"/reviews/{review_id}",
        json={"rating": 80, "comment": "Meu email eh teste@gmail.com"},
        headers={"X-Review-Token": token},
    )
    assert burla.status_code == 422

    # Paginacao SQL retorna fatias consistentes e preservando counts
    for idx in range(3):
        assert (
            aluno.post(
                "/reviews",
                json={
                    "siape": 7654321,
                    "credential": f"{idx}" * 64,
                    "rating": 60 + idx,
                    "comment": f"Comentario diferente {idx}",
                },
            ).status_code
            == 202
        )
    p1 = aluno.get(f"{QUEUE}?page=1&page_size=2", headers=admin.HEADERS).json()
    p2 = aluno.get(f"{QUEUE}?page=2&page_size=2", headers=admin.HEADERS).json()
    assert p1["total"] == 4 and p1["counts"]["review"] == 4
    assert len(p1["items"]) == 2 and len(p2["items"]) == 2
    assert {item["id"] for item in p1["items"]}.isdisjoint(
        {item["id"] for item in p2["items"]}
    )
