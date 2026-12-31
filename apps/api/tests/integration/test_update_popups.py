"""Avisos de atualização: configuração no painel e o que o servidor revela de público."""

import pytest

from . import test_admin_security as admin
from . import test_materials as materials

owner, materia = admin.owner, materials.materia
BASE = "/admin/api/update-popups"


def test_padrao_liga_avisos_e_lembretes(owner, client):
    config = client.get("/public/config").json()["update_popups"]
    assert config["offer"]["mode"] == "on"
    assert config["remind_group"] == {
        "mode": "on",
        "chance": 8,
        "title": "",
        "message": "",
    }
    assert config["guide"]["mode"] == "on"
    assert config["remind_backup"]["mode"] == "on"
    assert config["reminder_interval_days"] == 7


def test_painel_muda_modos_e_chance_e_o_app_enxerga(owner, client):
    corpo = client.get(BASE, headers=admin.HEADERS).json()
    corpo["group"] = {"mode": "test"}
    corpo["remind_review"] = {"mode": "off", "chance": 0}
    corpo["reminder_interval_days"] = 14
    salvo = client.put(BASE, json=corpo, headers=admin.HEADERS)
    assert salvo.status_code == 200, salvo.text
    publico = client.get("/public/config").json()["update_popups"]
    assert publico["group"]["mode"] == "test"
    assert publico["remind_review"] == {
        "mode": "off",
        "chance": 0,
        "title": "",
        "message": "",
    }
    assert publico["reminder_interval_days"] == 14


def test_aviso_da_integralizacao_nasce_ligado_e_o_painel_edita(owner, client):
    padrao = client.get("/public/config").json()["update_popups"]
    assert padrao["integralization_notice"]["enabled"] is True
    assert padrao["integralization_notice"]["title"] == ""
    corpo = client.get(BASE, headers=admin.HEADERS).json()
    corpo["integralization_notice"] = {"enabled": False, "title": "Atenção"}
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 200
    salvo = client.get("/public/config").json()["update_popups"][
        "integralization_notice"
    ]
    assert salvo["enabled"] is False
    assert salvo["title"] == "Atenção"
    corpo["integralization_notice"] = {"title": "x" * 121}
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 422


@pytest.mark.parametrize(
    "invalido",
    [
        {"offer": {"mode": "sempre"}},
        {"remind_group": {"mode": "on", "chance": 101}},
        {"reminder_interval_days": 0},
        {"inventado": {"mode": "on"}},
    ],
)
def test_painel_recusa_valores_invalidos(owner, client, invalido):
    base = client.get(BASE, headers=admin.HEADERS).json()
    resposta = client.put(BASE, json={**base, **invalido}, headers=admin.HEADERS)
    assert resposta.status_code == 422


def test_alteracoes_exigem_o_painel(client):
    assert client.put(BASE, json={}).status_code in {401, 403}


def test_updates_publico_nao_tem_dado_de_pessoa(client):
    resposta = client.get("/public/config/updates")
    assert resposta.status_code == 200
    corpo = resposta.json()
    assert set(corpo) == {"offer", "groups", "materials", "guide"}
    assert "max-age" in resposta.headers["cache-control"]


def test_texto_proprio_do_aviso_chega_ao_app_e_tem_limite(owner, client):
    corpo = client.get(BASE, headers=admin.HEADERS).json()
    corpo["guide"] = {"mode": "test", "title": "Saiu guia", "message": "Leia agora"}
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 200
    publico = client.get("/public/config").json()["update_popups"]
    assert publico["guide"] == {
        "mode": "test",
        "title": "Saiu guia",
        "message": "Leia agora",
    }
    corpo["guide"]["title"] = "x" * 121
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 422


def test_dias_de_novidade_decidem_que_grupo_ainda_e_novo(
    owner, materia, client, database
):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select

    from api.db.models import Classroom, ClassroomGroup

    with database.begin() as session:
        turma = session.scalar(select(Classroom).limit(1))
        session.add(
            ClassroomGroup(
                classroom_id=turma.id,
                position=0,
                platform="whatsapp",
                url="https://chat.whatsapp.com/AAAAAAAAAAAAAAAAAAAAAA",
                created_at=datetime.now(UTC) - timedelta(days=10),
            )
        )
    assert len(client.get("/public/config/updates").json()["groups"]) == 1
    corpo = client.get(BASE, headers=admin.HEADERS).json()
    assert corpo["novelty_days"] == 21
    corpo["novelty_days"] = 7
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 200
    assert client.get("/public/config/updates").json()["groups"] == []
    corpo["novelty_days"] = 22
    assert client.put(BASE, json=corpo, headers=admin.HEADERS).status_code == 422
