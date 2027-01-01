"""Conta do Perfil: o painel esconde, ordena e renomeia; o app recebe só o que está à mostra."""

import json
from copy import deepcopy

import pytest
from sqlalchemy import select

from api.account_menu import GROUPS, ITEMS, KEY
from api.db.models import AdminLog, SystemText

from . import test_admin_security as admin

owner = admin.owner
URL = "/admin/api/account-menu"


def overview(client):
    response = client.get(URL, headers=admin.HEADERS)
    assert response.status_code == 200, response.text
    return response.json()


def save(client, config, status=200):
    response = client.put(URL, json=config, headers=admin.HEADERS)
    assert response.status_code == status, response.text
    return response


def public(client):
    return client.get("/public/config").json()["account"]


def group(config, key):
    return next(item for item in config["groups"] if item["key"] == key)


def option(config, key):
    return next(
        item
        for group in config["groups"]
        for item in group["items"]
        if item["key"] == key
    )


def test_sem_nada_salvo_o_app_recebe_tudo_na_ordem_padrao(client):
    menu = public(client)
    assert [item["key"] for item in menu] == list(GROUPS)
    assert [item["label"] for item in menu] == [item.label for item in GROUPS.values()]
    assert {option["key"] for item in menu for option in item["items"]} == set(ITEMS)


def test_esconder_o_grupo_leva_todas_as_opcoes_dele(owner, client):
    config = overview(client)["config"]
    group(config, "recaps")["visible"] = False
    save(client, config)
    menu = public(client)
    assert "recaps" not in [item["key"] for item in menu]
    assert "wrapped" not in json.dumps(menu)
    # volta como estava: o que havia dentro não se perdeu
    group(config, "recaps")["visible"] = True
    save(client, config)
    recaps = next(item for item in public(client) if item["key"] == "recaps")
    assert [item["key"] for item in recaps["items"]] == ["wrapped", "recap"]


def test_esconder_uma_opcao_mantem_as_outras_e_a_ultima_leva_o_grupo(owner, client):
    config = overview(client)["config"]
    option(config, "wrapped")["visible"] = False
    save(client, config)
    recaps = next(item for item in public(client) if item["key"] == "recaps")
    assert [item["key"] for item in recaps["items"]] == ["recap"]
    option(config, "recap")["visible"] = False
    save(client, config)
    assert "recaps" not in [item["key"] for item in public(client)]


def test_ordem_nome_descricao_cor_e_grupo_de_cada_opcao(owner, client):
    config = overview(client)["config"]
    config["groups"].reverse()
    documents = group(config, "documents")
    documents.update(label="  Meus papéis ", description="Só os daqui", color="amber")
    course = group(config, "course")
    grades = next(item for item in course["items"] if item["key"] == "grades")
    course["items"].remove(grades)
    documents["items"].insert(0, grades)
    option(config, "recap")["when"] = "open"
    save(client, config)
    menu = public(client)
    assert menu[0]["key"] == list(GROUPS)[-1]
    papers = next(item for item in menu if item["key"] == "documents")
    assert (papers["label"], papers["description"], papers["color"]) == (
        "Meus papéis",
        "Só os daqui",
        "amber",
    )
    assert papers["items"][0]["key"] == "grades"
    recaps = next(item for item in menu if item["key"] == "recaps")
    assert {item["key"]: item["when"] for item in recaps["items"]} == {
        "wrapped": "always",
        "recap": "open",
    }


def _sem_grupo(config):
    config["groups"].pop()


def _grupo_repetido(config):
    config["groups"][0] = deepcopy(config["groups"][1])


def _sem_opcao(config):
    group(config, "course")["items"].pop()


def _opcao_repetida(config):
    items = group(config, "course")["items"]
    items[0] = deepcopy(items[1])


def _uso_de_dados_escondido(config):
    option(config, "data_usage")["visible"] = False


def _grupo_dos_dados_escondido(config):
    group(config, "data")["visible"] = False


def _uso_de_dados_em_outro_grupo(config):
    item = option(config, "data_usage")
    group(config, "data")["items"].remove(item)
    group(config, "course")["items"].append(item)


def _opcao_em_linha_direta(config):
    item = option(config, "flow")
    group(config, "course")["items"].remove(item)
    group(config, "edit_profile")["items"].append(item)


def _janela_sem_periodo(config):
    option(config, "theme")["when"] = "open"


def _nome_longo(config):
    group(config, "course")["label"] = "a" * 33


def _nome_em_duas_linhas(config):
    group(config, "course")["label"] = "Meu\ncurso"


def _cor_inventada(config):
    group(config, "course")["color"] = "url(x)"


def _campo_a_mais(config):
    group(config, "course")["link"] = "https://exemplo.invalido"


@pytest.mark.parametrize(
    "quebra",
    [
        _sem_grupo,
        _grupo_repetido,
        _sem_opcao,
        _opcao_repetida,
        _uso_de_dados_escondido,
        _grupo_dos_dados_escondido,
        _uso_de_dados_em_outro_grupo,
        _opcao_em_linha_direta,
        _janela_sem_periodo,
        _nome_longo,
        _nome_em_duas_linhas,
        _cor_inventada,
        _campo_a_mais,
    ],
)
def test_configuracao_invalida_nao_e_salva(owner, client, quebra):
    antes = public(client)
    config = overview(client)["config"]
    quebra(config)
    save(client, config, status=422)
    assert public(client) == antes


def test_restaurar_volta_ao_padrao_e_tudo_fica_na_auditoria(owner, client, database):
    config = overview(client)["config"]
    option(config, "backup")["visible"] = False
    group(config, "recaps").update(visible=False, label="Texto que não vai à auditoria")
    save(client, config)
    assert client.delete(URL, headers=admin.HEADERS).status_code == 204
    dados = overview(client)
    assert dados["config"] == dados["defaults"]
    with database.begin() as session:
        entries = {
            entry.action: entry.detail
            for entry in session.scalars(
                select(AdminLog).where(AdminLog.action.startswith("account_menu"))
            )
        }
        assert session.get(SystemText, KEY) is None
    assert set(entries) == {"account_menu.change", "account_menu.reset"}
    assert (
        entries["account_menu.change"]
        == "Escondidos: Retrospectivas, Backup das configurações. Convite para instalar: em cima"
    )


def test_opcao_nova_entra_no_grupo_dela_e_a_que_saiu_nao_atrapalha(client, database):
    """Quem configurou numa versão anterior não perde a escolha nem fica sem a novidade."""
    with database.begin() as session:
        session.add(
            SystemText(
                key=KEY,
                value=json.dumps(
                    {
                        "groups": [
                            {
                                "key": "data",
                                "color": "gray",
                                "items": [{"key": "data_usage"}],
                            },
                            {"key": "extinto", "color": "green", "items": []},
                            {
                                "key": "course",
                                "color": "green",
                                "items": [
                                    {"key": "aposentada"},
                                    {"key": "grades", "visible": False},
                                ],
                            },
                        ]
                    }
                ),
            )
        )
    menu = {item["key"]: item for item in public(client)}
    assert next(iter(menu)) == "data"
    assert menu["data"]["color"] == "gray"
    assert [item["key"] for item in menu["data"]["items"]] == ["data_usage", "backup"]
    assert [item["key"] for item in menu["course"]["items"]] == ["flow", "switch_link"]
    assert set(menu) == set(GROUPS)


@pytest.mark.parametrize("value", ["{", "[]", '{"groups": 3}', '{"groups": [1]}'])
def test_texto_estragado_no_banco_mostra_o_padrao(client, database, value):
    with database.begin() as session:
        session.add(SystemText(key=KEY, value=value))
    assert [item["key"] for item in public(client)] == list(GROUPS)


def test_convite_para_instalar_fica_em_cima_ate_o_painel_mudar(owner, client, database):
    def lugar():
        return client.get("/public/config").json()["install_card"]

    assert lugar() == "top"
    config = overview(client)["config"]
    for escolha in ("bottom", "off", "top"):
        save(client, config | {"install_card": escolha})
        assert lugar() == escolha == overview(client)["config"]["install_card"]
    save(client, config | {"install_card": "meio"}, status=422)
    save(client, config | {"install_card": "bottom"})
    assert client.delete(URL, headers=admin.HEADERS).status_code == 204
    assert lugar() == "top"
    # salvo antes de a opção existir, ou com um valor que saiu: em cima
    for antigo in ({}, {"install_card": "aposentado"}):
        with database.begin() as session:
            session.merge(
                SystemText(key=KEY, value=json.dumps({"groups": []} | antigo))
            )
        assert lugar() == "top"


def ligar(client, flag, enabled=True):
    response = client.put(
        f"/admin/api/flags/{flag}", json={"enabled": enabled}, headers=admin.HEADERS
    )
    assert response.status_code == 200, response.text


def test_o_painel_explica_por_que_uma_opcao_nao_aparece(owner, client):
    for flag in ("wrapped", "recap", "multiple_links", "doc_grades", "dpo_preliminar"):
        ligar(client, flag, False)
    notes = overview(client)["notes"]
    assert {key: note["state"] for key, note in notes.items()} == {
        "wrapped": "off",
        "recap": "off",
        "switch_link": "off",
        "grades": "paused",
        "dpo_preview": "paused",
        "whats_new": "off",
    }
    ligar(client, "recap")
    ligar(client, "multiple_links")
    notes = overview(client)["notes"]
    assert "recap" not in notes
    assert notes["switch_link"]["state"] == "depends"
    links = client.get("/admin/api/vinculos", headers=admin.HEADERS).json()
    client.put(
        "/admin/api/vinculos",
        json={**links, "allow_switch": False},
        headers=admin.HEADERS,
    )
    assert overview(client)["notes"]["switch_link"]["state"] == "off"


def test_so_quem_configura_o_app_mexe_na_conta(client):
    assert client.get(URL).status_code in {401, 403}
    assert client.put(URL, json={"groups": []}).status_code in {401, 403}
    assert client.delete(URL).status_code in {401, 403}
