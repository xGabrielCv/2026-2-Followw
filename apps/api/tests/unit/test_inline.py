"""Montar um serviço ou ler um cabeçalho não espera por nada: passar isso por uma thread só gasta."""

import inspect

from fastapi.routing import APIRoute

from api.main import app


def _calls(dependant):
    for item in dependant.dependencies:
        yield item.call
        yield from _calls(item)


def _sync(call) -> bool:
    return not (inspect.iscoroutinefunction(call) or inspect.isasyncgenfunction(call))


def test_nenhuma_dependencia_de_rota_passa_por_uma_thread(todas_as_rotas):
    routes = [route for _, route in todas_as_rotas(app) if isinstance(route, APIRoute)]
    assert len(routes) > 200, "as rotas incluídas precisam entrar na conta"
    assert {
        getattr(call, "__qualname__", repr(call))
        for route in routes
        for call in _calls(route.dependant)
        if _sync(call)
    } == set()
