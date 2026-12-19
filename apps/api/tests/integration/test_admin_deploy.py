"""Painel: acompanhamento da publicação (só leitura)."""

import importlib.util
import json
import pathlib

import pytest

from api import deploy_watch
from api.core.config import settings

_spec = importlib.util.spec_from_file_location(
    "admin_security_fixtures",
    pathlib.Path(__file__).with_name("test_admin_security.py"),
)
_fixtures = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_fixtures)
HEADERS, owner, roles = _fixtures.HEADERS, _fixtures.owner, _fixtures.roles

NOVO = "b" * 40
VELHO = "a" * 40


@pytest.fixture
def registro(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "deploy_status_dir", str(tmp_path))
    monkeypatch.setattr(deploy_watch, "RESULT_FILE", tmp_path / "resultado.json")
    (tmp_path / "running-commit").write_text(VELHO, encoding="utf-8")
    (tmp_path / "last-deploy.json").write_text(
        json.dumps(
            {
                "state": "sucesso",
                "message": "No ar",
                "commit": VELHO,
                "subject": "Antigo",
            }
        ),
        encoding="utf-8",
    )
    consultas = []

    async def falso(config, running, client=None):
        consultas.append((config.repo, config.branch, running))
        return {
            "head": {"sha": NOVO, "message": "Novo", "date": None, "url": ""},
            "compare": {
                "status": "ahead",
                "ahead_by": 1,
                "behind_by": 0,
                "commits": [{"sha": "bbbbbbbb", "message": "Novo", "date": None}],
                "files": 2,
                "migrations": [],
                "touches_deploy": False,
            },
        }

    monkeypatch.setattr(deploy_watch, "fetch_github", falso)
    return consultas


def test_moderador_nao_ve_a_publicacao(roles, registro):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert client.get("/admin/api/deploy", headers=HEADERS).status_code == 403
    assert client.post("/admin/api/deploy/check", headers=HEADERS).status_code == 403


def test_mostra_o_que_esta_no_ar_e_consulta_o_github_so_quando_pedido(roles, registro):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["administrator"])
    antes = client.get("/admin/api/deploy", headers=HEADERS).json()
    assert antes["status"]["running"] == VELHO
    assert antes["verdict"] == "sem_registro" and registro == []

    depois = client.post("/admin/api/deploy/check", headers=HEADERS).json()
    assert depois["verdict"] == "atrasado"
    assert depois["github"]["compare"]["ahead_by"] == 1
    assert registro == [("xGabrielCv/2026-2-Followw", "main", VELHO)]
    # e o resultado fica guardado para quem abrir o painel depois
    assert (
        client.get("/admin/api/deploy", headers=HEADERS).json()["verdict"] == "atrasado"
    )


def test_so_quem_configura_muda_o_acompanhamento_e_valores_ruins_sao_recusados(
    roles, registro
):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    corpo = {
        "enabled": True,
        "repo": "dono/nome",
        "branch": "main",
        "interval_minutes": 60,
    }
    ok = client.put("/admin/api/deploy/config", json=corpo, headers=HEADERS)
    assert ok.status_code == 200, ok.text
    assert ok.json()["config"]["interval_minutes"] == 60
    assert registro[-1][0] == "dono/nome"
    for ruim in (
        {**corpo, "repo": "dono/nome; ls"},
        {**corpo, "interval_minutes": 1},
        {**corpo, "extra": 1},
    ):
        assert (
            client.put(
                "/admin/api/deploy/config", json=ruim, headers=HEADERS
            ).status_code
            == 422
        )
    client.cookies.clear()
    client.cookies.update(cookies["moderator"])
    assert (
        client.put("/admin/api/deploy/config", json=corpo, headers=HEADERS).status_code
        == 403
    )


def test_desligado_nao_consulta_o_github(roles, registro):
    client, cookies, _ = roles
    client.cookies.clear()
    client.cookies.update(cookies["owner"])
    corpo = {
        "enabled": False,
        "repo": "dono/nome",
        "branch": "main",
        "interval_minutes": 30,
    }
    client.put("/admin/api/deploy/config", json=corpo, headers=HEADERS)
    antes = len(registro)
    resposta = client.post("/admin/api/deploy/check", headers=HEADERS).json()
    assert resposta["verdict"] == "desligado" and len(registro) == antes
