"""Restaurante universitário no painel: horários, preços, dias de cada campus e fechamentos."""

import json

import pytest
from sqlalchemy import select

from api.db.models import AdminLog, SystemText
from api.restaurant_config import KEY, RestaurantConfig

from . import test_admin_security as admin

owner = admin.owner
URL = "/admin/api/restaurant"


def save(client, config, status=200):
    response = client.put(URL, json=config, headers=admin.HEADERS)
    assert response.status_code == status, response.text
    return response.json()


def public(client):
    return client.get("/public/config").json()["restaurant"]


def test_sem_nada_salvo_vale_o_publicado_pela_unb(client):
    config = public(client)
    assert config == RestaurantConfig().model_dump()
    assert config["times"]["lunch"] == {"start": "11:00", "end": "14:30"}
    assert config["group_2"] == {"breakfast": 200, "lunch": 450, "dinner": 450}
    assert config["campuses"]["Ceilandia"] == {
        "weekdays": ["breakfast", "lunch", "dinner"],
        "saturday": ["breakfast", "lunch"],
        "sunday": [],
    }
    assert config["closures"] == []


def test_o_que_o_painel_salva_chega_ao_app_e_fica_na_auditoria(owner, client, database):
    config = client.get(URL, headers=admin.HEADERS).json()
    config["times"]["dinner"]["end"] = "20:00"
    config["group_4"]["lunch"] = 275
    # a ordem de quem marca não importa: sai sempre café, almoço, jantar
    config["campuses"]["Gama"]["saturday"] = ["lunch", "breakfast", "lunch"]
    config["closures"] = [
        {
            "campus": "todos",
            "starts": "2026-12-24",
            "ends": "2027-01-03",
            "message": "Recesso.",
        }
    ]
    save(client, config)

    app = public(client)
    assert app["times"]["dinner"]["end"] == "20:00"
    assert app["group_4"]["lunch"] == 275
    assert app["campuses"]["Gama"]["saturday"] == ["breakfast", "lunch"]
    assert app["closures"][0]["message"] == "Recesso."

    with database.begin() as session:
        registro = session.scalar(
            select(AdminLog).where(AdminLog.action == "restaurant.change")
        )
        assert registro is not None
        assert json.loads(registro.detail)["times"]["dinner"]["end"] == "20:00"

    # o padrão da UnB continua à mão para voltar
    padrao = client.get(f"{URL}/default", headers=admin.HEADERS).json()
    assert padrao == RestaurantConfig().model_dump()


@pytest.mark.parametrize(
    "mudanca",
    [
        {"times": {"lunch": {"start": "14:30", "end": "11:00"}}},
        {"times": {"lunch": {"start": "9h", "end": "14:30"}}},
        # o almoço não pode começar antes de o café acabar
        {"times": {"lunch": {"start": "09:00", "end": "14:30"}}},
        {"group_2": {"breakfast": -1, "lunch": 450, "dinner": 450}},
        {"campuses": {"Marte": {"weekdays": ["lunch"]}}},
        {"campuses": {"Gama": {"weekdays": ["lanche"]}}},
        {"closures": [{"starts": "2026-12-24", "ends": "2026-12-23"}]},
        {"closures": [{"starts": "2026-02-30", "ends": "2026-03-01"}]},
        {"closures": [{"starts": "2026-12-24", "ends": "2026-12-24"}] * 21},
        {"desconhecido": True},
    ],
)
def test_recusa_o_que_nao_faz_sentido(owner, client, mudanca):
    save(client, mudanca, status=422)
    assert public(client) == RestaurantConfig().model_dump()


def test_campus_que_faltar_no_envio_fica_com_o_padrao(owner, client):
    salvo = save(client, {"campuses": {"Gama": {"weekdays": ["lunch"]}}})
    assert salvo["campuses"]["Gama"]["weekdays"] == ["lunch"]
    assert (
        salvo["campuses"]["Darcy"]
        == RestaurantConfig().model_dump()["campuses"]["Darcy"]
    )


def test_valor_estragado_no_banco_volta_ao_padrao(client, database):
    with database.begin() as session:
        session.merge(SystemText(key=KEY, value='{"times": 3}'))
    assert public(client) == RestaurantConfig().model_dump()


def test_sem_conta_administrativa_nao_le_nem_muda(client):
    assert client.get(URL, headers=admin.HEADERS).status_code == 401
    save(client, {}, status=401)
