import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import get_args

import pytest
from pydantic import BaseModel

from api.community_limits import CommunityLimits, PublishQuotas
from api.db.models import AdminLog
from api.deploy_watch import DeployWatchConfig
from api.link_config import LinkConfig
from api.modules.admin import audit, community_hub, entry, remote, sync
from api.modules.admin.audit import compare
from api.modules.seat_monitor.settings import MonitorSettings
from api.notify import NotifyConfig
from api.recap_config import RecapConfig
from api.restaurant_config import RestaurantConfig
from api.semester_alert import SemesterAlertConfig
from api.update_popups import UpdatePopupsConfig

from . import test_admin_security as fixtures

HEADERS, owner, roles = fixtures.HEADERS, fixtures.owner, fixtures.roles


def test_auditoria_filtra_ordena_e_pagina_sem_perder_registros(roles, database):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    base = datetime(2026, 11, 1, 12, tzinfo=UTC)
    with database.begin() as session:
        session.add_all(
            [
                AdminLog(
                    action="synthetic-test",
                    target_type="post" if i % 2 else "material",
                    target_id=str(i),
                    actor_role="moderator",
                    detail="Justificativa sintética",
                    created_at=base + timedelta(minutes=i),
                )
                for i in range(27)
            ]
        )
    response = client.get(
        "/admin/api/log",
        headers=HEADERS,
        params={"action": "synthetic", "page_size": 10, "order": "oldest"},
    )
    assert response.status_code == 200
    result = response.json()
    assert result["total"] == 27 and len(result["items"]) == 10
    assert [item["target_id"] for item in result["items"]] == [
        str(i) for i in range(10)
    ]
    pages = [
        client.get(
            "/admin/api/log",
            headers=HEADERS,
            params={
                "action": "synthetic",
                "page_size": 10,
                "order": "oldest",
                "page": page,
            },
        ).json()
        for page in (1, 2, 3)
    ]
    assert len({item["target_id"] for page in pages for item in page["items"]}) == 27
    filtered = client.get(
        "/admin/api/log",
        headers=HEADERS,
        params={
            "action": "synthetic",
            "target": "post",
            "role": "moderator",
            "since": "2026-11-01",
            "until": "2026-11-01",
        },
    ).json()
    assert filtered["total"] == 13
    assert filtered["items"][0]["target_id"] == "25"
    assert (
        client.get(
            "/admin/api/log", headers=HEADERS, params={"actor": "inexistente"}
        ).json()["items"]
        == []
    )
    assert (
        client.get(
            "/admin/api/log",
            headers=HEADERS,
            params={"action": "synthetic", "since": "2026-11-02"},
        ).json()["total"]
        == 0
    )


def test_filtro_por_dia_segue_o_horario_de_brasilia(owner, client, database):
    # 22h de 1º de novembro em Brasília já é dia 2 em UTC; o painel mostra dia 1º.
    with database.begin() as session:
        session.add(
            AdminLog(
                action="noite.sintetica",
                created_at=datetime(2026, 11, 2, 1, tzinfo=UTC),
            )
        )

    def total(**dias):
        return client.get(
            "/admin/api/log",
            headers=HEADERS,
            params={"action": "noite.sintetica", **dias},
        ).json()["total"]

    assert total(since="2026-11-01", until="2026-11-01") == 1
    assert total(since="2026-11-02") == 0


def test_auditoria_mostra_o_que_mudou_desde_a_gravacao_anterior(owner, client):
    def salvar(**novo):
        atual = client.get("/admin/api/limits", headers=HEADERS).json()
        corpo = {k: v for k, v in atual.items() if k in CommunityLimits.model_fields}
        resposta = client.put(
            "/admin/api/limits", headers=HEADERS, json={**corpo, **novo}
        )
        assert resposta.status_code == 200, resposta.text

    def registros(**params):
        return client.get("/admin/api/log", headers=HEADERS, params=params).json()[
            "items"
        ]

    salvar(lost_photos=3)
    assert registros(action="community.limits")[0]["changes"] is None

    salvar(lost_photos=4)
    salvar(lost_photos=4)
    # o filtro da página não pode esconder a gravação com que se compara
    igual, mudou, _ = registros(action="community.limits", page_size=10)
    assert igual["changes"] == []
    assert mudou["changes"] == [{"path": ["lost_photos"], "before": 3, "after": 4}]
    assert {
        item["action"] for item in registros(action="community.limits,recap.change")
    } == {"community.limits"}
    texto = registros(action="admin.login") or registros(action="admin")
    assert all(item["changes"] is None for item in texto)


def test_compara_configuracao_aninhada():
    antes = {"a": {"b": 1, "c": [1]}, "d": True, "fora": 1}
    depois = {"a": {"b": 2, "c": [1]}, "d": True, "novo": None}
    assert [m.model_dump() for m in compare(antes, depois)] == [
        {"path": ["a", "b"], "before": 1, "after": 2},
        {"path": ["fora"], "before": 1, "after": None},
    ]


def _opcoes(modelo) -> set[str]:
    nomes = set()
    for nome, campo in modelo.model_fields.items():
        nomes.add(nome)
        for interno in _modelos(campo.annotation):
            nomes |= _opcoes(interno)
    return nomes


def _modelos(tipo):
    if isinstance(tipo, type) and issubclass(tipo, BaseModel):
        yield tipo
    for parte in get_args(tipo):
        yield from _modelos(parte)


def test_toda_acao_registrada_tem_nome_em_portugues():
    painel = Path(audit.__file__).parent
    nomes = set(
        re.findall(
            r"'([a-z_]+\.[a-z_.]+)': '",
            (painel / "dashboard-ui.js").read_text(encoding="utf-8"),
        )
    )
    registradas = {
        acao
        for arquivo in painel.parents[1].rglob("*.py")
        for chamada in re.findall(
            r"\b_?(?:log|audit)\(\s*(?:db, request|[\w.]*session),([^)]{0,160})",
            arquivo.read_text(encoding="utf-8"),
        )
        for acao in re.findall(r'"([a-z_]+\.[a-z_.]+)"', chamada)
    }
    assert len(registradas) > 60
    assert registradas - nomes == set()


def test_toda_opcao_da_auditoria_tem_nome_em_portugues():
    painel = Path(audit.__file__).parent
    nomes = set(
        re.findall(
            r"(\w+): '",
            (painel / "dashboard-audit-names.js").read_text(encoding="utf-8"),
        )
    )
    modelos = [
        entry.AppEntry,
        entry.WrappedWindow,
        CommunityLimits,
        NotifyConfig,
        RecapConfig,
        RestaurantConfig,
        DeployWatchConfig,
        sync.SyncSettings,
        LinkConfig,
        MonitorSettings,
        UpdatePopupsConfig,
        SemesterAlertConfig,
        PublishQuotas,
        community_hub.SettingsBody,
        remote.Change,
    ]
    faltando = {
        opcao
        for modelo in modelos
        for opcao in _opcoes(modelo) - {"trigger_id", "triggered_at"}
        if opcao not in nomes
    }
    assert faltando | (set(NotifyConfig().events) - nomes) == set()


@pytest.mark.parametrize(
    "params",
    [
        {"page": 0},
        {"page_size": 1000},
        {"order": "SQL"},
        {"since": "2026-11-02", "until": "2026-11-01"},
        {"until": "9999-12-31"},
        {"since": "0001-01-01"},
        {"unknown": "x"},
    ],
)
def test_auditoria_recusa_filtros_invalidos(owner, client, params):
    assert (
        client.get("/admin/api/log", headers=HEADERS, params=params).status_code == 422
    )


def test_moderador_nao_consulta_auditoria_mesmo_por_endpoint(roles):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert client.get("/admin/api/log", headers=HEADERS).status_code == 403
