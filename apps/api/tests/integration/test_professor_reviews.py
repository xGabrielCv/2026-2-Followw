import hashlib
import secrets
from uuid import UUID

import pytest
from pydantic import SecretStr
from sigaa_client import Credentials
from sqlalchemy import inspect, text

from api.db.models import (
    Classroom,
    ClassroomProfessor,
    Professor,
    ProfessorReview,
    Subject,
)

CREDENCIAIS = Credentials(registration="251000000", password=SecretStr("senha123"))


@pytest.fixture
def docentes(database):
    with database.begin() as session:
        session.add_all(
            [
                Subject(code="FGA0211", name="FUNDAMENTOS DE REDES DE COMPUTADORES"),
                Subject(code="FGA0003", name="COMPILADORES 1"),
            ]
        )
        tiago = Professor(
            siape=111, name="TIAGO ALVES FONSECA", unit_id=673, disciplines=[]
        )
        ana = Professor(
            siape=222,
            unit_id=673,
            name="ANA SOUZA",
            disciplines=[{"semester": "2026.2", "code": "FGA0003", "occurrences": 1}],
        )
        bruno = Professor(siape=333, name="BRUNO LIMA", unit_id=673, disciplines=[])
        # visto só numa turma de redes: casa com o Tiago do catálogo pelo nome
        tiago_turma = Professor(name="Tiago Alves Fonseca")
        session.add_all([tiago, ana, bruno, tiago_turma])
        session.flush()
        redes = Classroom(subject_code="FGA0211", number="01", semester="2026.2")
        session.add(redes)
        session.flush()
        session.add(
            ClassroomProfessor(classroom_id=redes.id, professor_id=tiago_turma.id)
        )


@pytest.fixture
def logado(client, cookies):
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    return client


def _avaliar(client, siape, rating, **body):
    response = client.post(
        "/reviews",
        json={
            "siape": siape,
            "rating": rating,
            "credential": secrets.token_hex(32),
            **body,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_avaliar_exige_login_e_docente_do_catalogo(client, docentes, cookies):
    assert client.post("/reviews", json={"siape": 111, "rating": 80}).status_code == 401
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    assert (
        client.post(
            "/reviews", json={"siape": 999, "rating": 80, "credential": "a" * 64}
        ).status_code
        == 404
    )


@pytest.mark.parametrize(
    "body",
    [
        {"rating": -1},
        {"rating": 101},
        {"rating": 50, "attendance": "sempre"},
        {"rating": 50, "comment": "a" * 1001},
        {"rating": 50, "subject": "FGA 0211"},
    ],
)
def test_avaliacao_invalida_retorna_422(logado, docentes, body):
    assert (
        logado.post(
            "/reviews", json={"siape": 111, "credential": "a" * 64, **body}
        ).status_code
        == 422
    )


def test_avaliacoes_guardam_criterios_contexto_e_filtram_semestre(logado, docentes):
    first = _avaliar(
        logado,
        111,
        90,
        subject="FGA0211",
        semester="2026.2",
        criteria={"clarity": 5, "organization": 4},
        comment="Uma experiência de ensino positiva e bem organizada.",
    )
    assert first["review"]["criteria"]["clarity"] == 5
    assert first["review"]["criteria"]["organization"] == 4
    assert first["review"]["criteria"]["assessment"] is None
    _avaliar(logado, 111, 50, semester="2025.2")
    _avaliar(logado, 111, 80, semester="2026.2", subject="FGA0003")
    public = logado.get(
        "/public/professors/111/reviews",
        params={"semester": "2026.2", "subject": "fga0211", "page_size": 1},
    ).json()
    assert public["total"] == 1 and public["summary"]["count"] == 3
    assert public["reviews"][0]["semester"] == "2026.2"
    assert (
        logado.get(
            "/public/professors/111/reviews",
            params={"page_size": 1, "page": 2, "order": "best"},
        ).json()["reviews"][0]["rating"]
        == 80
    )
    assert (
        logado.get(
            "/public/professors/111/reviews", params={"semester": "2023.1"}
        ).json()["reviews"]
        == []
    )


def test_comentario_duplicado_e_recusado_sem_identificar_estudante(logado, docentes):
    body = {
        "credential": "a" * 64,
        "siape": 111,
        "rating": 80,
        "semester": "2026.2",
        "subject": "FGA0211",
        "comment": "Comentário longo e idêntico para detectar repetição.",
    }
    assert logado.post("/reviews", json=body).status_code == 201
    assert logado.post("/reviews", json={**body, "rating": 90}).status_code == 409
    assert (
        logado.post("/reviews", json={**body, "semester": "2025.2"}).status_code == 201
    )
    for invalid in [
        {"criteria": {"clarity": 0}},
        {"criteria": {"organization": 6}},
        {"semester": "2026.9"},
        {"criteria": {"registration": "251000000"}},
    ]:
        assert logado.post("/reviews", json={**body, **invalid}).status_code == 422


def test_avaliacao_anonima_aparece_no_perfil_com_media_e_chamada(logado, docentes):
    criada = _avaliar(
        logado,
        111,
        90,
        comment="  Explica muito bem.  ",
        attendance="cobra",
        subject="fga0211",
    )
    assert len(criada["token"]) >= 32
    review = criada["review"]
    assert review["comment"] == "Explica muito bem."
    assert review["subject"] == {
        "code": "FGA0211",
        "name": "FUNDAMENTOS DE REDES DE COMPUTADORES",
    }
    assert len(review["month"]) == 7
    _avaliar(logado, 111, 71, attendance="varia")
    _avaliar(logado, 111, 60, comment="   ")

    logado.cookies.clear()
    perfil = logado.get("/public/professors/111/reviews")
    assert perfil.status_code == 200
    data = perfil.json()
    assert data["summary"] == {
        "count": 3,
        "average": 73.7,
        "attendance": {"cobra": 1, "nao_cobra": 0, "varia": 1},
    }
    assert [item["rating"] for item in data["reviews"]] == [60, 71, 90]
    assert data["reviews"][0]["comment"] is None
    assert "token" not in str(data)

    assert logado.get("/public/professors/222/reviews").json() == {
        "summary": None,
        "breakdown": None,
        "reviews": [],
        "total": 0,
        "page": 1,
        "page_size": 20,
    }
    assert logado.get("/public/professors/999/reviews").status_code == 404

    # nenhuma coluna liga a avaliação a quem avaliou
    assert {column.key for column in inspect(ProfessorReview).columns} == {
        "id",
        "professor_id",
        "subject_code",
        "rating",
        "semester",
        "criteria",
        "details",
        "tips",
        "assessment_notes",
        "comment",
        "attendance",
        "token_hash",
        "created_at",
        "updated_at",
    }


@pytest.mark.parametrize("credential", [None, "a" * 43, "g" * 64, "A" * 64, "a" * 63])
def test_nova_avaliacao_exige_credencial_hexadecimal_do_navegador(
    logado, docentes, credential
):
    body = {"siape": 111, "rating": 80}
    if credential is not None:
        body["credential"] = credential
    assert logado.post("/reviews", json=body).status_code == 422


def test_avaliacao_guarda_so_hmac_no_dominio_review(logado, docentes, database):
    import hmac

    from api.anonymous import resource_key
    from api.cookies import derive_key

    credential = secrets.token_hex(32)
    criada = _avaliar(logado, 111, 80, credential=credential)
    assert criada["token"] == credential
    with database() as session:
        verifier = session.get(ProfessorReview, UUID(criada["review"]["id"])).token_hash
    assert (
        verifier
        == hmac.digest(
            derive_key("followw:review"), credential.encode(), "sha256"
        ).hex()
    )
    assert verifier not in (
        credential,
        hashlib.sha256(credential.encode()).hexdigest(),
        resource_key(credential),
    )


def test_token_real_legado_edita_e_apaga_sem_regravar_verificador(
    logado, docentes, database
):
    token = secrets.token_urlsafe(32)
    assert len(token) == 43
    verifier = hashlib.sha256(token.encode()).hexdigest()
    criada = _avaliar(logado, 111, 40)
    identifier = UUID(criada["review"]["id"])
    with database.begin() as session:
        session.get(ProfessorReview, identifier).token_hash = verifier
    headers = {"X-Review-Token": token}
    assert (
        logado.put(
            f"/reviews/{identifier}", json={"rating": 90}, headers=headers
        ).status_code
        == 200
    )
    with database() as session:
        assert session.get(ProfessorReview, identifier).token_hash == verifier
    assert logado.delete(f"/reviews/{identifier}", headers=headers).status_code == 204


def test_so_quem_tem_login_e_o_segredo_edita_ou_apaga(
    client, logado, docentes, cookies
):
    criada = _avaliar(logado, 111, 40)
    review_id, token = criada["review"]["id"], criada["token"]

    logado.cookies.clear()
    headers = {"X-Review-Token": token}
    assert (
        client.put(
            f"/reviews/{review_id}", json={"rating": 85}, headers=headers
        ).status_code
        == 401
    )
    assert client.delete(f"/reviews/{review_id}", headers=headers).status_code == 401
    client.cookies.update(cookies(refresh=CREDENCIAIS))
    errado = {"X-Review-Token": "x" * 43}
    corpo = {"rating": 85, "attendance": "nao_cobra"}
    assert (
        client.put(f"/reviews/{review_id}", json=corpo, headers=errado).status_code
        == 404
    )
    assert client.delete(f"/reviews/{review_id}", headers=errado).status_code == 404

    certo = {"X-Review-Token": token}
    editada = client.put(f"/reviews/{review_id}", json=corpo, headers=certo)
    assert editada.status_code == 200
    assert editada.json()["rating"] == 85
    assert editada.json()["attendance"] == "nao_cobra"
    assert (
        client.get("/public/professors/111/reviews").json()["summary"]["average"] == 85
    )

    assert client.delete(f"/reviews/{review_id}", headers=certo).status_code == 204
    assert client.get("/public/professors/111/reviews").json()["summary"] is None
    assert client.delete(f"/reviews/{review_id}", headers=certo).status_code == 404


def test_notas_de_varios_docentes_de_uma_vez(logado, docentes):
    _avaliar(logado, 111, 80)
    _avaliar(logado, 111, 61)
    _avaliar(logado, 222, 30)

    response = logado.get("/public/professors/ratings?siape=111&siape=222&siape=333")
    assert response.status_code == 200
    assert response.json() == {
        "111": {
            "count": 2,
            "average": 70.5,
            "attendance": {"cobra": 0, "nao_cobra": 0, "varia": 0},
        },
        "222": {
            "count": 1,
            "average": 30.0,
            "attendance": {"cobra": 0, "nao_cobra": 0, "varia": 0},
        },
    }
    assert logado.get("/public/professors/ratings").status_code == 422


def test_ranking_conta_sem_avaliacao_como_zero_e_filtra_pela_materia(logado, docentes):
    _avaliar(logado, 111, 90)
    _avaliar(logado, 222, 40)

    def ranking(**params):
        page = logado.get("/public/professors", params=params).json()
        return [(item["siape"], item["rating"]) for item in page["items"]]

    assert ranking(order="best") == [
        (111, {"count": 1, "average": 90.0}),
        (222, {"count": 1, "average": 40.0}),
        (333, None),
    ]
    assert [siape for siape, _ in ranking(order="worst")] == [333, 222, 111]
    assert [siape for siape, _ in ranking(order="worst", rated="true")] == [222, 111]
    # pela turma (nome visto na turma) e pelo histórico de disciplinas do catálogo
    assert [siape for siape, _ in ranking(subject="redes de computadores")] == [111]
    assert [siape for siape, _ in ranking(subject="fga0003")] == [222]
    assert ranking(subject="inexistente") == []
    assert logado.get("/public/professors?order=pior").status_code == 422


def test_avaliacao_completa_guarda_escolhas_fechadas_e_resume_no_perfil(
    logado, docentes
):
    completa = {
        "criteria": {"clarity": 5, "difficulty": 4, "workload": 2, "feedback": 3},
        "would_retake": "sim",
        "modality": "presencial",
        "assessment_types": ["prova", "projeto"],
        "tags": ["aulas_dinamicas", "prova_justa"],
        "tips": "Faça as listas antes de cada prova.",
        "comment": "Explica com calma e tira dúvidas depois da aula.",
    }
    criada = _avaliar(logado, 111, 88, **completa)["review"]
    assert criada["tags"] == ["aulas_dinamicas", "prova_justa"]
    assert criada["tips"] == completa["tips"] and criada["would_retake"] == "sim"
    _avaliar(
        logado,
        111,
        60,
        criteria={"clarity": 3, "difficulty": 2},
        would_retake="talvez",
        assessment_types=["prova"],
        tags=["prova_justa"],
    )
    perfil = logado.get("/public/professors/111/reviews").json()
    resumo = perfil["breakdown"]
    assert resumo["criteria"]["clarity"] == 4.0
    assert (
        resumo["criteria"]["difficulty"] == 3.0
        and resumo["criteria"]["workload"] == 2.0
    )
    assert resumo["would_retake"] == {"sim": 1, "talvez": 1}
    assert resumo["assessment_types"] == {"prova": 2, "projeto": 1}
    assert resumo["tags"]["prova_justa"] == 2
    assert logado.get("/public/professors/222/reviews").json()["breakdown"] is None


@pytest.mark.parametrize(
    "invalida",
    [
        {"tags": ["texto_livre"]},
        {"tags": ["prova_justa"] * 9},
        {"assessment_types": ["cpf"]},
        {"would_retake": "talvez_sim"},
        {"modality": "outro"},
        {"criteria": {"difficulty": 6}},
        {"tips": "x" * 601},
    ],
)
def test_avaliacao_recusa_escolha_fora_da_lista(logado, docentes, invalida):
    corpo = {"siape": 111, "rating": 70, "credential": "a" * 64, **invalida}
    assert logado.post("/reviews", json=corpo).status_code == 422


def test_dica_tambem_passa_pelo_filtro_de_dados_pessoais(logado, docentes):
    corpo = {
        "siape": 111,
        "rating": 70,
        "credential": "a" * 64,
        "tips": "Fale com a monitora no e-mail ana.silva@gmail.com",
    }
    resposta = logado.post("/reviews", json=corpo)
    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["personal_data"]["types"] == ["email"]


def test_como_o_docente_avalia_passa_pelo_filtro_e_volta_na_leitura(logado, docentes):
    corpo = {
        "siape": 111,
        "rating": 70,
        "credential": "b" * 64,
        "assessment_notes": "Meu CPF é 123.456.789-09",
    }
    resposta = logado.post("/reviews", json=corpo)
    assert resposta.status_code == 422, resposta.text
    assert resposta.json()["personal_data"]["types"] == ["cpf"]
    corpo["assessment_notes"] = "Duas provas discursivas e um trabalho em grupo."
    criada = logado.post("/reviews", json=corpo)
    assert criada.status_code == 201, criada.text
    assert criada.json()["review"]["assessment_notes"] == corpo["assessment_notes"]


def test_materia_precisa_existir_e_semestre_ja_ter_comecado(logado, docentes, database):
    def enviar(**campos):
        return logado.post(
            "/reviews",
            json={
                "siape": 111,
                "rating": 80,
                "credential": secrets.token_hex(32),
                **campos,
            },
        )

    # um código que não é do catálogo apareceria como o nome da matéria
    for materia in ("61999990000", "251000000", "XYZ9999"):
        assert enviar(subject=materia).status_code == 422, materia
    assert enviar(subject="FGA0211", semester="2099.2").status_code == 422
    criada = enviar(subject="FGA0211", semester="2026.2")
    assert criada.status_code == 201, criada.text
    rota = f"/reviews/{criada.json()['review']['id']}"
    header = {"X-Review-Token": criada.json()["token"]}
    assert (
        logado.put(
            rota, json={"rating": 70, "subject": "XYZ9999"}, headers=header
        ).status_code
        == 422
    )
    # avaliação antiga, de matéria que saiu do catálogo, ainda pode ser corrigida
    with database.begin() as session:
        session.execute(text("UPDATE professor_reviews SET subject_code = 'VELHA01'"))
    corrigida = logado.put(
        rota, json={"rating": 70, "subject": "VELHA01"}, headers=header
    )
    assert corrigida.status_code == 200, corrigida.text


def test_criterios_removidos_nao_sao_mais_aceitos(logado, docentes):
    corpo = {"siape": 111, "rating": 70, "credential": "c" * 64}
    for chave in ("engagement", "material"):
        resposta = logado.post("/reviews", json={**corpo, "criteria": {chave: 3}})
        assert resposta.status_code == 422
