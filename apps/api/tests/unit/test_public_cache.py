from types import SimpleNamespace

from pydantic import BaseModel

from api import public_cache


class _Body(BaseModel):
    value: int


def _request(etag: str = ""):
    return SimpleNamespace(headers={"if-none-match": etag} if etag else {})


async def test_reaproveita_por_pouco_tempo_e_responde_304(monkeypatch):
    public_cache.clear()
    monkeypatch.setattr(public_cache.settings, "public_cache_seconds", 30)
    built = []

    async def build():
        built.append(1)
        return _Body(value=len(built))

    first = await public_cache.public_json(_request(), "k", build)
    again = await public_cache.public_json(_request(), "k", build)
    assert first.body == again.body == b'{"value":1}' and len(built) == 1
    for sent in (first.headers["etag"], "W/" + first.headers["etag"]):
        unchanged = await public_cache.public_json(_request(sent), "k", build)
        assert unchanged.status_code == 304 and unchanged.body == b""


async def test_sem_prazo_monta_a_cada_pedido(monkeypatch):
    public_cache.clear()
    monkeypatch.setattr(public_cache.settings, "public_cache_seconds", 0)
    values = iter([1, 2])

    async def build():
        return _Body(value=next(values))

    assert (
        await public_cache.public_json(_request(), "k", build)
    ).body == b'{"value":1}'
    assert (
        await public_cache.public_json(_request(), "k", build)
    ).body == b'{"value":2}'
