"""Impasse no banco: o PostgreSQL desfaz uma das transações, e repeti-la do começo resolve."""

import asyncio
from contextlib import asynccontextmanager

import pytest
from sqlalchemy.exc import IntegrityError, OperationalError

from api.db import main


class _Recusa(Exception):
    def __init__(self, sqlstate: str) -> None:
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


def _erro(sqlstate: str) -> OperationalError:
    return OperationalError("comando", {}, _Recusa(sqlstate))


@pytest.fixture
def banco(monkeypatch):
    """Motor de mentira: cada transação consome a próxima falha da lista, até não sobrar nenhuma."""
    falhas: list[Exception] = []
    transacoes: list[str] = []

    class Conexao:
        async def run_sync(self, _):
            transacoes.append("esquema")
            if falhas:
                raise falhas.pop(0)

    class Motor:
        @asynccontextmanager
        async def begin(self):
            yield Conexao()

    async def sem_espera(_):
        return None

    monkeypatch.setattr(main, "maintenance_engine", Motor())
    monkeypatch.setattr(main.asyncio, "sleep", sem_espera)
    return falhas, transacoes


def test_atualizacao_do_esquema_recomeca_depois_de_um_impasse(banco):
    falhas, transacoes = banco
    falhas += [_erro("40P01"), _erro("40P01")]
    asyncio.run(main.update_schema())
    assert len(transacoes) == 3


def test_atualizacao_do_esquema_nao_insiste_para_sempre(banco):
    falhas, transacoes = banco
    falhas += [_erro("40P01")] * 10
    with pytest.raises(OperationalError):
        asyncio.run(main.update_schema())
    assert len(transacoes) == main._SCHEMA_ATTEMPTS


def test_outra_falha_do_esquema_aparece_na_hora(banco):
    falhas, transacoes = banco
    falhas += [_erro("42501")]
    with pytest.raises(OperationalError):
        asyncio.run(main.update_schema())
    assert len(transacoes) == 1


class _Sessao:
    def __init__(self) -> None:
        self.info: dict = {}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return None

    async def commit(self):
        return None

    async def rollback(self):
        return None


@pytest.mark.parametrize(
    ("erro", "tentativas"),
    [
        (_erro("40P01"), 2),
        (IntegrityError("comando", {}, Exception("repetido")), 2),
        (_erro("57014"), 1),
    ],
    ids=["impasse", "linha repetida", "tempo esgotado"],
)
def test_gravacao_so_se_repete_quando_o_banco_desfez_tudo(
    monkeypatch, erro, tentativas
):
    async def sem_contexto(_):
        return None

    monkeypatch.setattr(main, "apply_context", sem_contexto)
    chamadas = []

    async def grava(_):
        chamadas.append(1)
        if len(chamadas) == 1:
            raise erro
        return "gravado"

    gravacao = main.Database(_Sessao).write(grava)
    if tentativas == 1:
        with pytest.raises(OperationalError):
            asyncio.run(gravacao)
    else:
        assert asyncio.run(gravacao) == "gravado"
    assert len(chamadas) == tentativas
