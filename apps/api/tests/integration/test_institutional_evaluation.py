from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sigaa_client import Credentials


@pytest.fixture
def portal():
    from api.modules.me.router import router

    app = FastAPI()
    app.include_router(router, prefix="/me")
    return TestClient(app)


_PATH = "/me/institutional-evaluation"


def test_avaliacao_exige_sessao_e_nao_aceita_escrita(portal):
    assert portal.get(_PATH).status_code == 401
    for method in ("POST", "PATCH", "PUT", "DELETE"):
        assert portal.request(method, _PATH).status_code == 405


@pytest.mark.parametrize("available", [True, False])
def test_avaliacao_retorna_somente_disponibilidade_sem_cache(
    portal, cookies, stub_sigaa, available
):
    check = AsyncMock(return_value=available)
    stub_sigaa.institutional_evaluations = SimpleNamespace(has_pending=check)
    portal.cookies.update(
        cookies(refresh=Credentials(registration="251000000", password="teste"))
    )
    response = portal.get(_PATH)
    assert response.status_code == 200
    assert response.json() == {"available": available}
    assert response.headers["cache-control"] == "no-store"
    check.assert_awaited_once()
