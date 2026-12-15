from concurrent.futures import ThreadPoolExecutor

from sigaa_client import Credentials
from sqlalchemy import select

from api.db.models import ForumPost
from api.modules.forum import service


def create(client, cookies, kind="duvida"):
    client.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="sintetica123"))
    )
    response = client.post(
        "/forum",
        json={
            "kind": kind,
            "title": "Pergunta para organizar os estudos",
            "body": "Texto sintético.",
        },
    )
    assert response.status_code == 201
    return response.json()


def test_autor_resolve_reabre_e_visitante_filtra_sem_credencial(client, cookies):
    post = create(client, cookies)
    path = f"/forum/{post['id']}/resolved"
    assert post["resolved"] is False
    response = client.patch(path, json={"resolved": True})
    assert response.status_code == 200, response.text
    assert response.json()["resolved"] is True
    client.cookies.clear()
    assert client.get("/forum", params={"order": "resolved"}).json()["total"] == 1
    assert client.get("/forum", params={"order": "unresolved"}).json()["total"] == 0
    assert client.patch(path, json={"resolved": False}).status_code == 401
    client.cookies.update(
        cookies(refresh=Credentials(registration="252000000", password="sintetica123"))
    )
    client.headers["X-Followw-Author"] = "b" * 64
    assert client.patch(path, json={"resolved": False}).status_code == 404
    client.headers["X-Followw-Author"] = "a" * 64
    assert client.patch(path, json={"resolved": False}).json()["resolved"] is False


def test_post_nao_e_duvida_e_nao_aceita_resolucao(client, cookies):
    post = create(client, cookies, "post")
    assert (
        client.patch(
            f"/forum/{post['id']}/resolved", json={"resolved": True}
        ).status_code
        == 422
    )


def test_respostas_concorrentes_respeitam_limite_e_contador_atomico(
    client, cookies, database, monkeypatch
):
    post = create(client, cookies)
    monkeypatch.setattr(service, "MAX_REPLIES", 1)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda number: client.post(
                    f"/forum/{post['id']}/replies",
                    json={"body": f"Resposta sintética {number}"},
                ),
                range(2),
            )
        )
    assert sorted(response.status_code for response in responses) == [201, 409]
    with database() as session:
        assert session.scalar(select(ForumPost.reply_count)) == 1
    reply = next(
        response for response in responses if response.status_code == 201
    ).json()["replies"][0]
    assert (
        client.delete(f"/forum/{post['id']}/replies/{reply['id']}").status_code == 204
    )
    with database() as session:
        assert session.scalar(select(ForumPost.reply_count)) == 0


def test_publicacoes_e_respostas_longas_duplicadas_sao_recusadas_sem_identificar_aluno(
    client, cookies
):
    create(client, cookies)
    body = {
        "kind": "duvida",
        "title": "Pergunta longa sem duplicar a comunidade",
        "body": "Uma explicação suficientemente longa para comparar o conteúdo da publicação.",
    }
    first = client.post("/forum", json=body)
    assert first.status_code == 201
    client.headers["X-Followw-Author"] = "b" * 64
    duplicate = client.post("/forum", json={**body, "body": body["body"].upper()})
    assert duplicate.status_code == 409
    path = f"/forum/{first.json()['id']}/replies"
    reply = {
        "body": "Resposta completa para esclarecer a pergunta sem publicar cópias iguais."
    }
    assert client.post(path, json=reply).status_code == 201
    client.headers["X-Followw-Author"] = "c" * 64
    assert client.post(path, json=reply).status_code == 409
    assert client.post(path, json={"body": "Obrigado"}).status_code == 201
    assert client.post(path, json={"body": "Obrigado"}).status_code == 201


def _login(client, cookies):
    client.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="sintetica123"))
    )


def test_dica_de_materia_exige_materia_e_aceita_classificacao(
    client, cookies, database
):
    from api.db.models import Subject

    with database.begin() as session:
        session.add(Subject(code="FGA0030", name="ESTRUTURAS DE DADOS 2"))
    _login(client, cookies)
    base = {
        "kind": "dica",
        "title": "Como estudar para as provas",
        "body": "Resolva as listas antes de cada prova.",
    }
    assert client.post("/forum", json=base).status_code == 422
    response = client.post(
        "/forum",
        json={
            **base,
            "subject": "fga0030",
            "topic": "provas",
            "difficulty": 4,
            "semester": "2026.1",
        },
    )
    assert response.status_code == 201, response.text
    item = response.json()
    assert (item["kind"], item["topic"], item["difficulty"], item["semester"]) == (
        "dica",
        "provas",
        4,
        "2026.1",
    )
    assert (
        client.get("/forum", params={"kind": "dica", "topic": "provas"}).json()["total"]
        == 1
    )
    assert client.get("/forum", params={"topic": "listas"}).json()["total"] == 0


def test_classificacao_e_fixa_e_dificuldade_so_em_dicas(client, cookies):
    _login(client, cookies)
    base = {"title": "Um título válido", "body": "Texto sintético."}
    for extra in (
        {"kind": "duvida", "difficulty": 3},
        {"kind": "post", "semester": "2026.1"},
        {"kind": "experiencia", "difficulty": 9},
        {"kind": "experiencia", "semester": "26.1"},
        {"kind": "recurso", "topic": "qualquer coisa livre"},
    ):
        assert client.post("/forum", json={**base, **extra}).status_code == 422, extra
    ok = client.post(
        "/forum",
        json={**base, "kind": "experiencia", "difficulty": 2, "topic": "carga"},
    )
    assert ok.status_code == 201, ok.text
    assert (
        client.post(
            "/forum", json={**base, "kind": "recurso", "title": "Outro título aqui"}
        ).status_code
        == 201
    )


def test_guia_tem_fase_do_curso_e_novas_categorias(client, cookies):
    _login(client, cookies)
    base = {
        "title": "Como pedir intercâmbio",
        "summary": "Passo a passo para quem quer estudar fora.",
        "body": "Primeiro procure o setor responsável. " * 3,
    }
    invalid = client.post("/tutorials", json={**base, "category": "x"})
    assert invalid.status_code == 422
    invalid = client.post(
        "/tutorials", json={**base, "category": "vida", "level": "doutor"}
    )
    assert invalid.status_code == 422
    ok = client.post(
        "/tutorials", json={**base, "category": "bolsas", "level": "calouro"}
    )
    assert ok.status_code in (200, 201, 202), ok.text
    listed = client.get("/tutorials", params={"level": "calouro"})
    assert listed.status_code == 200
    assert {item["category"] for item in listed.json()} <= {"bolsas"}
