import importlib.util
import pathlib
import secrets
from uuid import uuid4

import pytest
from sqlalchemy import select, text

# Os testes ficam fora de um pacote: reaproveita as fixtures de cargos do arquivo irmão.
_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles

OUTRO_APARELHO = "b" * 64
NOVO = {
    "credential": "9" * 64,
    "category": "bug",
    "title": "O app trava ao abrir a agenda",
    "body": "Ao abrir a agenda do dia a tela fica branca por alguns segundos.",
}


def abrir(client, **extra):
    response = client.post(
        "/support/tickets", json={**NOVO, "credential": secrets.token_hex(32), **extra}
    )
    assert response.status_code == 201, response.text
    data = response.json()
    return data, {"X-Ticket-Key": data["key"]}


def como(client, cookies):
    client.cookies.clear()
    client.cookies.update(cookies)


def test_chave_do_chamado_e_gerada_no_navegador_e_so_verificador_fica_no_banco(client):
    credential = "c" * 64
    response = client.post("/support/tickets", json={**NOVO, "credential": credential})
    assert response.status_code == 201
    assert response.json()["key"] == credential


def test_recurso_anonimo_vincula_decisao_e_exige_revisor_independente(roles, database):
    from uuid import UUID

    from api.db.models import AdminLog

    http, cookies, users = roles
    identifier, decision = uuid4(), uuid4()
    with database.begin() as session:
        session.add(
            AdminLog(
                id=decision,
                action="delete",
                target_type="post",
                target_id=str(identifier),
                actor_id=UUID(users["moderator"]["id"]),
                actor_role="moderator",
            )
        )
    http.cookies.clear()
    ticket, key = abrir(
        http,
        category="moderation_review",
        related_type="post",
        related_id=str(identifier),
    )
    tid = ticket["id"]
    assert not http.get(f"/support/tickets/{tid}", headers=key).json()[
        "appeal_author_proven"
    ]
    assert (
        http.get(
            f"/support/tickets/{tid}", headers={"X-Ticket-Key": "a" * 43}
        ).status_code
        == 404
    )
    como(http, cookies["moderator"])
    detail = http.get(f"/admin/api/tickets/{tid}", headers=HEADERS).json()
    assert detail["appeal_decision_id"] == str(decision)
    final = {
        "body": "Revisão concluída com justificativa pública.",
        "status": "resolved",
        "appeal_outcome": "accepted",
    }
    assert (
        http.post(
            f"/admin/api/tickets/{tid}/reply", headers=HEADERS, json=final
        ).status_code
        == 409
    )
    assert (
        http.patch(
            f"/admin/api/tickets/{tid}", headers=HEADERS, json={"status": "resolved"}
        ).status_code
        == 409
    )
    como(http, cookies["administrator"])
    assert (
        http.post(
            f"/admin/api/tickets/{tid}/reply", headers=HEADERS, json=final
        ).status_code
        == 204
    )
    http.cookies.clear()
    view = http.get(f"/support/tickets/{tid}", headers=key).json()
    assert view["appeal_outcome"] == "accepted" and view["status"] == "resolved"
    assert "appeal_decision_id" not in view
    assert view["messages"][-1]["body"] == final["body"]
    with database() as session:
        audit = session.scalar(
            select(AdminLog.detail).where(AdminLog.action == "appeal.accepted")
        )
    assert audit == "resolved"
    assert final["body"] not in audit


@pytest.mark.parametrize("proof", ["a" * 42, "a" * 44, "g" * 64, "+" * 43, "a" * 63])
def test_prova_de_autoria_exige_hexadecimal_novo_ou_token_urlsafe_legado(client, proof):
    response = client.post(
        "/support/tickets",
        json={
            **NOVO,
            "category": "moderation_review",
            "related_type": "review",
            "related_id": str(uuid4()),
            "author_proof": proof,
        },
    )
    assert response.status_code == 422


def test_recurso_sem_referencia_e_recusado_sem_enumerar_conteudo(client):
    assert (
        client.post(
            "/support/tickets", json={**NOVO, "category": "moderation_review"}
        ).status_code
        == 422
    )
    ticket, key = abrir(
        client,
        category="moderation_review",
        related_type="post",
        related_id=str(uuid4()),
    )
    assert (
        client.get(f"/support/tickets/{ticket['id']}", headers=key).status_code == 200
    )


def test_abre_consulta_responde_e_encerra_sem_nenhum_login(client):
    ticket, key = abrir(client)
    assert ticket["number"] >= 1
    assert len(ticket["key"]) >= 32 and len(ticket["recovery_code"]) == 19

    view = client.get(f"/support/tickets/{ticket['id']}", headers=key).json()
    assert view["status"] == "open"
    assert [m["sender"] for m in view["messages"]] == ["student"]

    replied = client.post(
        f"/support/tickets/{ticket['id']}/messages",
        json={"body": "Acontece só no celular."},
        headers=key,
    ).json()
    assert replied["message_count"] == 2

    closed = client.post(f"/support/tickets/{ticket['id']}/close", headers=key).json()
    assert closed["status"] == "closed" and closed["can_reopen"] is True
    assert (
        client.post(
            f"/support/tickets/{ticket['id']}/messages",
            json={"body": "Mais uma coisa."},
            headers=key,
        ).status_code
        == 409
    )
    reopened = client.post(
        f"/support/tickets/{ticket['id']}/reopen", headers=key
    ).json()
    assert reopened["status"] == "open"


def test_recurso_repetido_e_recusado_sem_revelar_chamado_anterior(client):
    body = {
        **NOVO,
        "category": "moderation_review",
        "related_type": "post",
        "related_id": str(uuid4()),
    }
    assert client.post("/support/tickets", json=body).status_code == 201
    response = client.post("/support/tickets", json=body)
    assert response.status_code == 409 and "id" not in response.json()


def test_credencial_de_conteudo_removido_comprova_posse_sem_identificar_aluno(
    roles, database
):
    from api.anonymous import resource_key
    from api.db.models import AdminLog

    http, _, _ = roles
    identifier = uuid4()
    with database.begin() as session:
        session.add(
            AdminLog(
                action="delete",
                target_type="post",
                target_id=str(identifier),
                content_proof=resource_key("a" * 64),
            )
        )
    http.cookies.clear()
    ticket, key = abrir(
        http,
        category="moderation_review",
        related_type="post",
        related_id=str(identifier),
        author_proof="a" * 64,
    )
    assert (
        http.get(f"/support/tickets/{ticket['id']}", headers=key).json()[
            "appeal_author_proven"
        ]
        is True
    )


@pytest.mark.parametrize("removida", [False, True])
@pytest.mark.parametrize("prova_correta", [False, True])
@pytest.mark.parametrize("legada", [False, True])
def test_credencial_da_avaliacao_comprova_so_posse_antes_e_depois_da_remocao(
    client, database, removida, prova_correta, legada
):
    from api.db.models import AdminLog, Professor, ProfessorReview
    from api.modules.professor_reviews.service import _hash

    identifier = uuid4()
    credential = secrets.token_urlsafe(32) if legada else secrets.token_hex(32)
    unrelated = secrets.token_urlsafe(32) if legada else secrets.token_hex(32)
    with database.begin() as session:
        if removida:
            session.add(
                AdminLog(
                    action="delete",
                    target_type="review",
                    target_id=str(identifier),
                    content_proof=_hash(credential),
                )
            )
        else:
            professor = Professor(
                siape=111, name="DOCENTE TESTE", unit_id=673, disciplines=[]
            )
            session.add(professor)
            session.flush()
            session.add(
                ProfessorReview(
                    id=identifier,
                    professor_id=professor.id,
                    rating=80,
                    token_hash=_hash(credential),
                )
            )
    ticket, key = abrir(
        client,
        category="moderation_review",
        related_type="review",
        related_id=str(identifier),
        author_proof=credential if prova_correta else unrelated,
    )
    view = client.get(f"/support/tickets/{ticket['id']}", headers=key).json()
    assert view["appeal_author_proven"] is prova_correta
    assert "appeal_decision_id" not in view
    assert credential not in str(view)


def test_prova_de_avaliacao_nao_aceita_verificador_do_dominio_resource(
    client, database
):
    from api.anonymous import resource_key
    from api.db.models import AdminLog

    identifier = uuid4()
    credential = secrets.token_hex(32)
    with database.begin() as session:
        session.add(
            AdminLog(
                action="delete",
                target_type="review",
                target_id=str(identifier),
                content_proof=resource_key(credential),
            )
        )
    ticket, key = abrir(
        client,
        category="moderation_review",
        related_type="review",
        related_id=str(identifier),
        author_proof=credential,
    )
    assert (
        client.get(f"/support/tickets/{ticket['id']}", headers=key).json()[
            "appeal_author_proven"
        ]
        is False
    )


@pytest.mark.parametrize("via_denuncia", [False, True])
def test_moderacao_preserva_verificador_da_avaliacao_para_recurso(
    roles, database, via_denuncia
):
    from api.db.models import AdminLog, Professor, ProfessorReview, Report
    from api.modules.professor_reviews.service import _hash

    http, cookies, _ = roles
    identifier, report_id = uuid4(), uuid4()
    credential = secrets.token_hex(32)
    with database.begin() as session:
        professor = Professor(
            siape=111, name="DOCENTE TESTE", unit_id=673, disciplines=[]
        )
        session.add(professor)
        session.flush()
        session.add(
            ProfessorReview(
                id=identifier,
                professor_id=professor.id,
                rating=80,
                token_hash=_hash(credential),
            )
        )
        if via_denuncia:
            session.add(
                Report(
                    id=report_id,
                    target_type="review",
                    target_id=identifier,
                    reason="spam",
                )
            )
    como(http, cookies["moderator"])
    if via_denuncia:
        response = http.post(
            f"/admin/api/reports/{report_id}",
            headers=HEADERS,
            json={"action": "accept", "reason": "Conteúdo removido pela moderação."},
        )
    else:
        response = http.delete(
            f"/admin/api/content/review/{identifier}", headers=HEADERS
        )
    assert response.status_code == 204, response.text
    with database() as session:
        assert session.get(ProfessorReview, identifier) is None
        decision = session.scalar(
            select(AdminLog).where(
                AdminLog.target_id == str(report_id if via_denuncia else identifier),
                AdminLog.action == ("report.accept" if via_denuncia else "delete"),
            )
        )
        assert decision.content_proof == _hash(credential)
    http.cookies.clear()
    for proof, expected in [(credential, True), (secrets.token_hex(32), False)]:
        ticket, key = abrir(
            http,
            category="moderation_review",
            related_type="review",
            related_id=str(identifier),
            author_proof=proof,
            title="Revisar remoção da avaliação própria"
            if expected
            else "Revisar remoção com outra prova",
        )
        assert (
            http.get(f"/support/tickets/{ticket['id']}", headers=key).json()[
                "appeal_author_proven"
            ]
            is expected
        )


def test_terceiros_nao_acessam_nem_enumeram_chamados(client):
    ticket, key = abrir(client)
    wrong = {"X-Ticket-Key": "x" * 43}
    for headers in (wrong, {"X-Ticket-Key": uuid4().hex + uuid4().hex}):
        response = client.get(f"/support/tickets/{ticket['id']}", headers=headers)
        assert response.status_code == 404
    inexistente = client.get(f"/support/tickets/{uuid4()}", headers=key)
    certo_com_chave_errada = client.get(
        f"/support/tickets/{ticket['id']}", headers=wrong
    )
    assert inexistente.json() == certo_com_chave_errada.json()
    assert client.get(f"/support/tickets/{ticket['id']}").status_code == 422


def test_servidor_guarda_so_verificadores_e_texto_cifrado(client, database):
    ticket, _ = abrir(client)
    with database() as session:
        row = session.execute(
            text("SELECT secret_hash, recovery_hash, title, author_key FROM tickets")
        ).one()
        message = session.execute(text("SELECT body FROM ticket_messages")).scalar_one()
    blob = " ".join(map(str, row)) + message
    assert ticket["key"] not in blob and ticket["recovery_code"] not in blob
    assert row.title.startswith("v2:") and message.startswith("v2:")
    assert NOVO["title"] not in blob and NOVO["body"] not in blob
    assert "a" * 64 not in blob  # o segredo do aparelho nunca é guardado


def test_recuperacao_troca_a_chave_e_a_antiga_deixa_de_valer(client):
    ticket, old = abrir(client)
    client.headers.pop("X-Followw-Author")  # outro navegador: sem nada do aparelho
    errado = client.post(
        "/support/recover",
        json={"id": ticket["id"], "code": "0000-0000-0000-0000", "new_key": "d" * 64},
    )
    assert errado.status_code == 404
    recovered = client.post(
        "/support/recover",
        json={
            "id": ticket["id"],
            "code": ticket["recovery_code"].lower().replace("-", " "),
            "new_key": "d" * 64,
        },
    )
    assert recovered.status_code == 200
    new = {"X-Ticket-Key": recovered.json()["key"]}
    assert (
        client.get(f"/support/tickets/{ticket['id']}", headers=new).status_code == 200
    )
    assert (
        client.get(f"/support/tickets/{ticket['id']}", headers=old).status_code == 404
    )


def test_recuperacao_tem_limite_de_tentativas_por_chamado(client):
    ticket, _ = abrir(client)
    codes = [
        client.post(
            "/support/recover",
            json={
                "id": ticket["id"],
                "code": "AAAA-BBBB-CCCC-DDDD",
                "new_key": "d" * 64,
            },
        ).status_code
        for _ in range(8)
    ]
    assert codes[:5] == [404] * 5 and 429 in codes[5:]


@pytest.mark.parametrize(
    "texto",
    [
        "Meu CPF é 123.456.789-09 e preciso de ajuda",
        "Me responda em aluno@exemplo.com por favor",
        "Minha matrícula é 190012345 e deu erro",
    ],
)
def test_dados_pessoais_no_texto_sao_recusados(client, texto):
    response = client.post("/support/tickets", json={**NOVO, "body": texto})
    assert response.status_code == 422
    assert "dados que identifiquem" in response.json()["detail"]


def test_abrir_chamado_tem_cota_por_origem_de_rede_e_por_hora(client):
    for _ in range(10):
        abrir(client)
    assert client.post("/support/tickets", json=NOVO).status_code == 429


def test_abrir_nao_exige_nem_guarda_identificador_de_aparelho(client, database):
    client.headers.pop("X-Followw-Author")
    ticket, _ = abrir(client)
    with database() as session:
        assert (
            session.execute(text("SELECT author_key FROM tickets")).scalar_one() is None
        )
    assert ticket["number"] >= 1


def test_categoria_invalida_e_texto_curto_sao_recusados(client):
    assert (
        client.post("/support/tickets", json={**NOVO, "category": "x"}).status_code
        == 422
    )
    assert (
        client.post("/support/tickets", json={**NOVO, "title": "oi"}).status_code == 422
    )


def test_fluxo_completo_aluno_e_atendimento(client, roles):
    http, cookies, users = roles
    http.cookies.clear()
    ticket, key = abrir(http, related_type="review", related_id=str(uuid4()))
    tid = ticket["id"]

    como(http, cookies["moderator"])
    fila = http.get("/admin/api/tickets", headers=HEADERS).json()
    assert fila["total"] == 1 and fila["items"][0]["number"] == ticket["number"]
    assert http.get("/admin/api/tickets/summary", headers=HEADERS).json()["open"] == 1
    assert (
        http.patch(
            f"/admin/api/tickets/{tid}",
            json={
                "assign": True,
                "assigned_to": users["moderator"]["id"],
                "priority": "high",
            },
            headers=HEADERS,
        ).status_code
        == 204
    )
    assert (
        http.post(
            f"/admin/api/tickets/{tid}/note",
            json={"body": "Parece o mesmo bug do iOS."},
            headers=HEADERS,
        ).status_code
        == 204
    )
    assert (
        http.post(
            f"/admin/api/tickets/{tid}/reply",
            json={
                "body": "Obrigado! Qual celular você usa?",
                "status": "waiting_student",
            },
            headers=HEADERS,
        ).status_code
        == 204
    )
    interno = http.get(f"/admin/api/tickets/{tid}", headers=HEADERS).json()
    assert [m["sender"] for m in interno["messages"]] == ["student", "note", "staff"]
    assert (
        interno["assigned_name"] == "moderator-teste" and interno["priority"] == "high"
    )

    http.cookies.clear()
    visto = http.get(f"/support/tickets/{tid}", headers=key).json()
    assert visto["status"] == "waiting_student"
    assert [m["sender"] for m in visto["messages"]] == ["student", "staff"]
    assert "Parece o mesmo bug" not in str(visto)  # nota interna nunca chega ao aluno
    assert "moderator-teste" not in str(visto)

    http.post(
        f"/support/tickets/{tid}/messages",
        json={"body": "Um Android antigo."},
        headers=key,
    )
    assert http.get(f"/support/tickets/{tid}", headers=key).json()["status"] == "open"

    como(http, cookies["administrator"])
    assert (
        http.post(
            f"/admin/api/tickets/{tid}/reply",
            json={"body": "Corrigido na versão nova.", "status": "closed"},
            headers=HEADERS,
        ).status_code
        == 204
    )
    http.cookies.clear()
    final = http.get(f"/support/tickets/{tid}", headers=key).json()
    assert (
        final["status"] == "closed" and final["can_reopen"] is False
    )  # encerrado pelo atendimento
    assert http.post(f"/support/tickets/{tid}/reopen", headers=key).status_code == 409

    como(http, cookies["owner"])
    log = http.get("/admin/api/log", headers=HEADERS).json()["items"]
    assert {"support.reply", "support.note", "support.update"} <= {
        e["action"] for e in log
    }


def test_moderador_nao_atribui_a_outro_e_so_o_cargo_com_contas_atribui(client, roles):
    http, cookies, users = roles
    http.cookies.clear()
    ticket, _ = abrir(http)
    body = {"assign": True, "assigned_to": users["administrator"]["id"]}
    como(http, cookies["moderator"])
    assert (
        http.patch(
            f"/admin/api/tickets/{ticket['id']}", json=body, headers=HEADERS
        ).status_code
        == 403
    )
    como(http, cookies["administrator"])
    assert (
        http.patch(
            f"/admin/api/tickets/{ticket['id']}", json=body, headers=HEADERS
        ).status_code
        == 204
    )


def test_filtros_e_busca_da_fila(client, roles):
    http, cookies, _ = roles
    http.cookies.clear()
    abrir(http, category="bug", title="Agenda quebrada no celular")
    abrir(http, category="praise", title="Adorei o simulador de grades")
    como(http, cookies["moderator"])
    get = lambda query: http.get("/admin/api/tickets" + query, headers=HEADERS).json()
    assert get("")["total"] == 2
    assert get("?category=praise")["total"] == 1
    assert get("?q=simulador")["items"][0]["category"] == "praise"
    assert get("?assignee=none")["total"] == 2
    assert get("?status=closed")["total"] == 0
    # "²" parece algarismo mas não é número, e uma página absurda passa do que o banco conta
    assert get("?q=%C2%B2")["total"] == 0
    assert get(f"?page={10**30}") == {
        "items": [],
        "total": 2,
        "page": 10**30,
        "page_size": 25,
    }
    assert (
        http.get("/admin/api/tickets?category=nada", headers=HEADERS).status_code == 422
    )


def test_rotas_de_atendimento_exigem_sessao(client):
    for method, path in [("GET", ""), ("GET", "/summary"), ("GET", f"/{uuid4()}")]:
        response = client.request(method, "/admin/api/tickets" + path, headers=HEADERS)
        assert response.status_code == 401


def test_chamado_guarda_o_vinculo_do_envio_barrado_sem_o_dado(client, database):
    barrado = client.post(
        "/support/tickets", json={**NOVO, "body": "meu cpf é 123.456.789-09"}
    ).json()["personal_data"]
    contexto = {
        "area": "materials",
        "formats": barrado["formats"],
        "shapes": barrado["shapes"],
    }
    pedido = {**NOVO, "category": "personal_data_error", "blocked": contexto}
    pedido["credential"] = secrets.token_hex(32)
    assert client.post("/support/tickets", json=pedido).status_code == 201
    with database() as session:
        salvo = session.execute(
            text("SELECT blocked_context FROM tickets")
        ).scalar_one()
    assert "cpf_formatted" in salvo and "123.456" not in salvo
    # o desenho não aceita dígitos nem letras de volta
    vazando = {**contexto, "shapes": ["123.456.789-09"]}
    pedido = {**NOVO, "category": "personal_data_error", "blocked": vazando}
    pedido["credential"] = secrets.token_hex(32)
    assert client.post("/support/tickets", json=pedido).status_code == 422
