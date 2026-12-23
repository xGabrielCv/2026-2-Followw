from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address

import pytest
from fastapi import HTTPException

from api import network_guard, network_refresh
from api.modules.admin import network


class _Store:
    """Banco mínimo: textos por chave."""

    def __init__(self, rows):
        self.rows = rows

    async def get(self, _model, key):
        return self.rows.get(key)


def _sessions(rows):
    @asynccontextmanager
    async def factory():
        yield _Store(rows)

    factory.begin = factory
    return factory


class _Row:
    def __init__(self, value="", age=timedelta()):
        self.value = value
        self.updated_at = datetime.now(UTC) - age


@pytest.fixture
def saved(monkeypatch):
    written = {}

    async def save(_session, key, value):
        written[key] = value

    async def no_context(_session):
        return None

    monkeypatch.setattr(network, "save", save)
    monkeypatch.setattr(network_refresh, "apply_context", no_context)
    return written


async def test_baixa_a_lista_do_brasil_quando_a_implantacao_exige(monkeypatch, saved):
    async def registry():
        return "lacnic|BR|ipv4|200.0.0.0|256|2000|allocated\n" * network.MIN_RANGES

    monkeypatch.setattr(network, "download_registry", registry)
    monkeypatch.setattr(network_refresh, "async_session", _sessions({}))
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", True)

    assert await network_refresh.refresh_once() == 1
    assert saved[network_guard.BRAZIL_KEY].startswith("200.0.0.0/24")


async def test_lista_recente_nao_e_baixada_de_novo(monkeypatch, saved):
    rows = {network_guard.BRAZIL_KEY: _Row("200.0.0.0/24", timedelta(days=1))}
    monkeypatch.setattr(network_refresh, "async_session", _sessions(rows))
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", True)

    assert await network_refresh.refresh_once() == 0
    assert saved == {}


async def test_falha_ou_lista_truncada_mantem_a_anterior(monkeypatch, saved):
    async def truncated():
        return "lacnic|BR|ipv4|200.0.0.0|256|2000|allocated\n"

    monkeypatch.setattr(network, "download_registry", truncated)
    rows = {network_guard.BRAZIL_KEY: _Row("200.0.0.0/24", timedelta(days=30))}
    monkeypatch.setattr(network_refresh, "async_session", _sessions(rows))
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", True)

    assert await network_refresh.refresh_once() == 0
    assert saved == {}
    with pytest.raises(HTTPException):
        network.complete([], network.MIN_RANGES)


async def test_sem_nada_ligado_nao_baixa(monkeypatch, saved):
    monkeypatch.setattr(network_refresh, "async_session", _sessions({}))
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", False)
    assert await network_refresh.refresh_once() == 0


async def test_lista_que_nunca_chegou_e_buscada_logo(monkeypatch, saved):
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", True)
    monkeypatch.setattr(network_refresh, "async_session", _sessions({}))
    assert await network_refresh._next_wait() == network_refresh._RETRY_MISSING

    velha = {network_guard.BRAZIL_KEY: _Row("200.0.0.0/24", timedelta(days=30))}
    monkeypatch.setattr(network_refresh, "async_session", _sessions(velha))
    assert await network_refresh._next_wait() == network_refresh._EVERY


@pytest.mark.parametrize(("exigido", "motivo"), [(True, "pais"), (False, None)])
def test_sem_lista_so_a_implantacao_barra_quem_vem_de_fora(
    monkeypatch, exigido, motivo
):
    monkeypatch.setattr(network_guard.app_settings, "brazil_only", exigido)
    regras = network_guard.read_settings_value(None).model_copy(
        update={"brazil_only": True}
    )
    estado = network_guard.State(regras, network_guard.Ranges(), {}, {})

    assert network_guard.verdict(estado, ip_address("8.8.8.8")) == motivo
    assert network_guard.verdict(estado, ip_address("127.0.0.1")) is None
