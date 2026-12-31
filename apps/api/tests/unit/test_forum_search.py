"""Busca do fórum: a memória comum pode encolher no meio do pedido sem sumir com resultado."""

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

from api.modules.forum import search


async def test_memoria_cheia_nao_esconde_publicacao(monkeypatch):
    quando = datetime(2026, 9, 1, tzinfo=UTC)
    monkeypatch.setattr(search, "_MAX_ENTRIES", 5)
    antigas = [uuid.uuid4() for _ in range(5)]
    novas = [uuid.uuid4() for _ in range(5)]
    monkeypatch.setattr(
        search, "_prepared", {key: (quando, "prova de calculo") for key in antigas}
    )
    candidatas = [SimpleNamespace(id=key, updated_at=quando) for key in antigas + novas]
    publicacoes = [
        SimpleNamespace(id=key, updated_at=quando, title="Prova", body="de cálculo")
        for key in novas
    ]
    respostas = iter([candidatas, publicacoes])

    class Sessao:
        async def execute(self, _query):
            linhas = next(respostas)
            return SimpleNamespace(all=lambda: linhas)

    achadas = await search.find(Sessao(), None, "cálculo")
    assert achadas == antigas + novas
    assert len(search._prepared) == 5
