import importlib
from pathlib import Path

import api


def test_comando_api_nao_habilita_log_bruto_de_ip_e_url(monkeypatch):
    options = []
    monkeypatch.setattr(
        api.uvicorn, "run", lambda *args, **kwargs: options.append(kwargs)
    )
    _entrada()()
    assert options[0].get("access_log") is False


def _entrada():
    # `api.main` vira o módulo da aplicação depois de importado; recarrega para pegar a função do comando
    return importlib.reload(api).main


def test_comando_api_so_escuta_na_propria_maquina_por_padrao(monkeypatch):
    chamadas = []
    monkeypatch.setattr(
        api.uvicorn, "run", lambda *args, **kwargs: chamadas.append(kwargs)
    )
    monkeypatch.delenv("API_HOST", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    _entrada()()
    assert chamadas[0]["host"] == "127.0.0.1"
    assert chamadas[0]["reload"] is True


def test_bind_aberto_exige_escolha_explicita_e_producao_nao_recarrega(monkeypatch):
    chamadas = []
    monkeypatch.setattr(
        api.uvicorn, "run", lambda *args, **kwargs: chamadas.append(kwargs)
    )
    monkeypatch.setenv("API_HOST", "0.0.0.0")
    monkeypatch.setenv("ENVIRONMENT", "production")
    _entrada()()
    assert chamadas[0]["host"] == "0.0.0.0"
    assert chamadas[0]["reload"] is False


def test_todo_servidor_local_aguenta_cliente_que_desiste_no_meio_da_conexao():
    """No Windows, o laço padrão fecha a porta (WinError 64) e o processo segue vivo sem atender."""
    raiz = Path(__file__).parents[4]
    script = (raiz / "scripts" / "run.ps1").read_text("utf-8-sig")
    diretos = [linha for linha in script.splitlines() if "'uvicorn'" in linha]
    assert diretos
    assert all("asyncio:SelectorEventLoop" in linha for linha in diretos)
    navegador = (raiz / "apps" / "api" / "tests" / "e2e_server.py").read_text("utf8")
    assert 'loop="asyncio:SelectorEventLoop"' in navegador
