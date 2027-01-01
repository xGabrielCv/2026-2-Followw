import importlib
import logging

from fastapi.middleware.httpsredirect import HTTPSRedirectMiddleware
from sqlalchemy.ext.asyncio import AsyncSession

import api.main as main_module
from api.core.config import settings
from api.main import app


def test_httpx_logs_silenciados():
    assert logging.getLogger("httpx").level == logging.WARNING
    assert logging.getLogger("httpcore").level == logging.WARNING


def test_health_verifica_postgres_sem_cookies(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    assert response.headers["cache-control"] == "no-store"
    assert "/health" not in client.get("/openapi.json").json()["paths"]


def test_health_retorna_503_sem_detalhes_da_conexao(client, monkeypatch):
    execute = AsyncSession.execute

    async def unavailable(self, statement, *args, **kwargs):
        if str(statement) == "SELECT 1":
            raise OSError("conexão interna")
        return await execute(self, statement, *args, **kwargs)

    monkeypatch.setattr(AsyncSession, "execute", unavailable)
    response = client.get("/api/health")
    assert response.status_code == 503
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"detail": "Banco de dados indisponível."}


def test_redireciona_https_em_producao(monkeypatch):
    original = settings.environment
    monkeypatch.setattr(settings, "environment", "production")
    importlib.reload(main_module)
    try:
        assert any(
            m.cls is HTTPSRedirectMiddleware for m in main_module.app.user_middleware
        )
    finally:
        monkeypatch.setattr(settings, "environment", original)
        importlib.reload(main_module)


def test_mintlify_docs_retorna_html_com_redirecionamento(client):
    response = client.get("/docs")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    assert "Mintlify" in response.text
    assert settings.docs_url in response.text


def test_rotas_respondem_com_e_sem_prefixo_api(client):
    for path in ("/openapi.json", "/api/openapi.json", "/api/docs"):
        assert client.get(path).status_code == 200
    assert client.get("/api/openapi.json").json()["servers"] == [{"url": "/api"}]


def test_openapi_agrupa_recursos_publicos_sem_ocultar_rotas_privadas(client):
    schema = client.get("/openapi.json").json()
    groups = {group["name"]: group["tags"] for group in schema["x-tagGroups"]}
    assert groups["Public"] == [
        "Public Classrooms",
        "Public Courses",
        "Public Professors",
        "Public Restaurant",
        "Public Search",
        "Public Config",
        "Public Subjects",
    ]
    tags = {tag["name"]: tag for tag in schema["tags"]}
    assert "/public/professors" in schema["paths"]
    assert "/public/professors/{siape}" in schema["paths"]
    assert "/professors" not in schema["paths"]
    assert tags["Public Classrooms"]["x-displayName"] == "Classrooms"
    assert tags["Public Courses"]["x-displayName"] == "Courses"
    assert tags["Public Professors"]["x-displayName"] == "Professors"
    assert tags["Public Restaurant"]["x-displayName"] == "Restaurant"
    assert tags["Public Search"]["x-displayName"] == "Search"
    assert tags["Public Subjects"]["x-displayName"] == "Subjects"
    grouped_tags = {tag for group in groups.values() for tag in group}
    for path, methods in schema["paths"].items():
        for operation in methods.values():
            assert set(operation["tags"]) <= grouped_tags
            assert bool(set(operation["tags"]) & set(groups["Public"])) == (
                path.startswith("/public/")
            )


def test_cors_libera_origens_configuradas_com_credenciais(client):
    for origin in ("https://followw.app",):
        response = client.options(
            "/me",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
            },
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin
        assert response.headers["access-control-allow-credentials"] == "true"


def test_cors_nao_libera_origem_desconhecida(client):
    response = client.get("/docs", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in response.headers


def test_a_partida_sai_da_varredura_do_coletor():
    import gc

    from fastapi.testclient import TestClient

    with TestClient(app):
        assert gc.get_freeze_count() > 100_000
