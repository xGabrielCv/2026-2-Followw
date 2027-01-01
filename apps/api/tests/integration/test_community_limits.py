import pytest
from fastapi import HTTPException

from api.community_limits import CommunityLimits, forget_cached_limits

from . import test_admin_security as admin
from . import test_materials as materials

owner, roles = admin.owner, admin.roles
materia, logado = materials.materia, materials.logado


def test_limites_admin_sao_aplicados_sem_apagar_material(
    owner, materia, client, cookies
):
    defaults = client.get("/admin/api/limits", headers=admin.HEADERS).json()
    assert defaults == CommunityLimits().model_dump()
    changed = {**defaults, "materials_per_subject": 1, "forum_replies": 1}
    assert (
        client.put("/admin/api/limits", json=changed, headers=admin.HEADERS).status_code
        == 200
    )
    logs = client.get(
        "/admin/api/log", params={"action": "community.limits"}, headers=admin.HEADERS
    ).json()
    assert logs["total"] == 1
    from sigaa_client import Credentials

    client.cookies.clear()
    client.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="sintetica123"))
    )
    assert client.get(materials.URL).json()["limits"]["max_per_subject"] == 1
    first = materials._enviar(client, materials._png()).json()
    assert materials._enviar(client, materials._png((1, 2, 3))).status_code == 409
    assert client.get(f"{materials.URL}/{first['id']}").status_code == 200
    post = client.post(
        "/forum",
        json={
            "kind": "duvida",
            "title": "Limites configurados",
            "body": "Dúvida sintética",
        },
    ).json()
    assert (
        client.post(
            f"/forum/{post['id']}/replies", json={"body": "Primeira"}
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/forum/{post['id']}/replies", json={"body": "Segunda"}
        ).status_code
        == 409
    )


@pytest.mark.parametrize(
    "cargo,status", [("moderator", 403), ("administrator", 200), ("owner", 200)]
)
def test_limites_exigem_permissao_de_configuracao(roles, cargo, status):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies[cargo])
    assert client.get("/admin/api/limits", headers=admin.HEADERS).status_code == status
    assert (
        client.put(
            "/admin/api/limits",
            json=CommunityLimits().model_dump(),
            headers=admin.HEADERS,
        ).status_code
        == status
    )


@pytest.mark.parametrize(
    "body",
    [
        {"forum_replies": 501},
        {"materials_file_mb": 21},
        {"materials_per_subject": 31},
        {"materials_subject_mb": 31},
        {"materials_subject_mb": 0},
        {"materials_total_gb": 0},
        {"forum_replies": "10"},
        {"terminal": "comando"},
    ],
)
def test_painel_nao_aumenta_tetos_nem_aceita_campos_livres(owner, client, body):
    assert (
        client.put("/admin/api/limits", json=body, headers=admin.HEADERS).status_code
        == 422
    )


def test_espaco_total_dos_materiais_vale_o_que_o_painel_mostra():
    """O painel aceita até 500 GB; nenhum teto escondido pode cortar antes."""
    from api.community_limits import CommunityLimits
    from api.modules.materials.service import total_cap

    for gigas in (1, 50, 500):
        assert total_cap(CommunityLimits(materials_total_gb=gigas)) == gigas * 1024**3


def test_teto_global_de_materiais_recusa_upload_e_limpa_arquivo(
    client, cookies, database, tmp_path, monkeypatch
):
    from io import BytesIO

    from PIL import Image
    from sigaa_client import Credentials

    from api.core.config import settings
    from api.db.models import Subject
    from api.modules.materials import service as materials_service

    monkeypatch.setattr(settings, "materials_dir", str(tmp_path))
    monkeypatch.setattr(materials_service, "total_cap", lambda _: 50)
    with database.begin() as session:
        session.add(Subject(code="FGA0999", name="MATERIA LIMITE GLOBAL"))

    out = BytesIO()
    Image.new("RGB", (20, 20), (10, 20, 30)).save(out, format="PNG")
    client.cookies.update(
        cookies(refresh=Credentials(registration="251", password="p"))
    )
    resposta = client.post(
        "/materials/FGA0999",
        data={
            "title": "Arquivo acima do teto global",
            "kind": "prova",
            "semester": "2026.2",
        },
        files={"file": ("item.png", out.getvalue(), "image/png")},
    )
    assert resposta.status_code == 409
    assert [p for p in tmp_path.rglob("*") if p.is_file()] == []


async def test_responder_nao_gasta_a_cota_de_publicar(monkeypatch):
    from starlette.requests import Request

    from api import rate_limit

    async def cota(_db, _group, limit):
        return limit, 0, 0

    async def folga(_db):
        return 1

    monkeypatch.setattr(rate_limit, "effective_quota", cota)
    monkeypatch.setattr(rate_limit, "network_quota_multiplier", folga)
    rate_limit.reset_memory()
    pedido = Request({"type": "http", "method": "POST", "headers": [], "client": None})
    publicar = rate_limit.publish_quota("teste-forum", 2).dependency
    responder = rate_limit.publish_quota("teste-forum", 6).dependency
    for _ in range(6):
        await responder(pedido, None)
    await publicar(pedido, None)
    await publicar(pedido, None)
    with pytest.raises(HTTPException) as recusa:
        await publicar(pedido, None)
    assert recusa.value.status_code == 429
    rate_limit.reset_memory()


def test_folga_por_rede_multiplica_a_cota_de_publicacao(owner, materia, logado, client):
    """Muitos alunos saem pelo mesmo IP no campus; o painel precisa abrir folga."""
    guide = {
        "title": "Como usar a biblioteca",
        "category": "outros",
        "summary": "Um resumo sintético do guia de teste.",
        "body": "Texto sintético com tamanho suficiente para o guia. " * 3,
    }

    def post(index):
        return client.post(
            "/tutorials", json={**guide, "title": f"Guia número {index}"}
        ).status_code

    assert [post(i) for i in range(4)] == [201, 201, 201, 429]
    values = client.get("/admin/api/limits", headers=admin.HEADERS).json()
    values["network_quota_multiplier"] = 2
    saved = client.put("/admin/api/limits", json=values, headers=admin.HEADERS)
    assert saved.status_code == 200
    try:
        assert post(5) == 201
    finally:
        forget_cached_limits()


def test_pedido_vencido_some_da_lista_e_libera_a_vaga(owner, materia, client, database):
    from datetime import UTC, datetime, timedelta

    from api.db.models import MaterialRequest

    with database.begin() as session:
        for dias, tipo in ((40, "lista"), (5, "resumo")):
            session.add(
                MaterialRequest(
                    subject_code="FGA0030",
                    kind=tipo,
                    requester_key=str(dias) * 32,
                    created_at=datetime.now(UTC) - timedelta(days=dias),
                )
            )

    def abertos():
        todos = client.get("/materials/requests").json()
        da_materia = client.get(f"{materials.URL}/requests").json()["items"]
        assert {p["kind"] for p in todos} == {p["kind"] for p in da_materia}
        return {p["kind"] for p in todos}

    assert abertos() == {"lista", "resumo"}
    limites = client.get("/admin/api/limits", headers=admin.HEADERS).json()
    limites["requests_open_days"] = 30
    assert (
        client.put("/admin/api/limits", json=limites, headers=admin.HEADERS).status_code
        == 200
    )
    assert abertos() == {"resumo"}


def test_prazo_para_reabrir_chamado_vem_do_painel(owner, client, database):
    from datetime import UTC, datetime, timedelta

    from api.modules.support.models import Ticket

    from .test_support import abrir

    ticket, key = abrir(client)
    url = f"/support/tickets/{ticket['id']}"
    assert client.post(f"{url}/close", headers=key).json()["can_reopen"] is True
    with database.begin() as session:
        session.get(Ticket, ticket["id"]).closed_at = datetime.now(UTC) - timedelta(
            days=10
        )
    assert client.get(url, headers=key).json()["can_reopen"] is True
    limites = client.get("/admin/api/limits", headers=admin.HEADERS).json()
    limites["ticket_reopen_days"] = 7
    assert (
        client.put("/admin/api/limits", json=limites, headers=admin.HEADERS).status_code
        == 200
    )
    assert client.get(url, headers=key).json()["can_reopen"] is False
    assert client.post(f"{url}/reopen", headers=key).status_code == 409
