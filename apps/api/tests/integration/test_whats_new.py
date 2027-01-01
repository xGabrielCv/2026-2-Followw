"""Aviso "O que há de novo": release do GitHub ou texto manual, configurado no painel."""

from datetime import UTC, datetime, timedelta

import pytest

from api import whats_new

from . import test_admin_security as admin

owner = admin.owner
BASE = "/admin/api/whats-new"


@pytest.fixture
def novidades(owner, client, monkeypatch, tmp_path):
    monkeypatch.setenv("CAMPUS_TRANSPORT_DATA_DIR", str(tmp_path))
    chamadas = []

    async def consultar(repo):
        chamadas.append(repo)
        return whats_new.ReleaseCache(
            checked_at=datetime.now(UTC),
            repo=repo,
            release=whats_new.Release(
                tag="v1.0.0",
                name="Primeira versão",
                body="## Novo\n\n- Aviso de novidades",
                url=f"https://github.com/{repo}/releases/tag/v1.0.0",
                published_at="2026-12-15T10:00:00Z",
            ),
        )

    monkeypatch.setattr(whats_new, "fetch_release", consultar)
    client.consultas = chamadas
    return client


def publico(client):
    return client.get("/public/config").json()["whats_new"]


def salvar(client, **campos):
    return client.put(BASE, json=campos, headers=admin.HEADERS)


def test_sem_release_nem_texto_nada_aparece(novidades, tmp_path):
    assert publico(novidades) is None
    estado = novidades.get(BASE, headers=admin.HEADERS).json()
    assert estado["config"]["display"] == "normal"
    assert estado["test_text"]["source"] == "manual"


def test_release_do_github_vira_o_aviso_e_so_e_consultada_uma_vez_por_dia(
    novidades,
):
    resposta = salvar(novidades, source="release", display="normal")
    assert resposta.status_code == 200, resposta.text
    aviso = publico(novidades)
    assert aviso["version"] == "v1.0.0" and aviso["title"] == "Primeira versão"
    assert "Aviso de novidades" in aviso["body"] and aviso["display"] == "normal"
    assert len(novidades.consultas) == 1
    publico(novidades)
    assert len(novidades.consultas) == 1
    antiga = whats_new.read_cache().model_copy(
        update={"checked_at": datetime.now(UTC) - timedelta(hours=25)}
    )
    whats_new.write_cache(antiga)
    assert whats_new.is_stale(whats_new.read_cache(), antiga.repo, datetime.now(UTC))
    assert not whats_new.is_stale(
        antiga.model_copy(update={"checked_at": datetime.now(UTC)}),
        antiga.repo,
        datetime.now(UTC),
    )


def test_texto_manual_muda_a_chave_e_pode_ser_excluido(novidades):
    teste = novidades.get(BASE, headers=admin.HEADERS).json()["test_text"]
    assert salvar(novidades, **teste).status_code == 200
    primeiro = publico(novidades)
    assert (
        primeiro["title"] == "Texto de teste" and primeiro["version"] == "v0.0.1-teste"
    )
    assert salvar(novidades, **{**teste, "body": teste["body"] + "\n\nMais uma linha."})
    assert publico(novidades)["key"] != primeiro["key"]
    apagado = novidades.delete(f"{BASE}/manual", headers=admin.HEADERS)
    assert apagado.status_code == 200
    assert apagado.json()["config"]["body"] == ""
    # volta à release do GitHub
    assert novidades.post(f"{BASE}/refresh", headers=admin.HEADERS).status_code == 200
    assert publico(novidades)["version"] == "v1.0.0"


def test_desligado_ainda_entrega_o_texto_mas_marca_o_modo(novidades):
    salvar(novidades, source="release", display="off")
    assert publico(novidades) is None or publico(novidades)["display"] == "off"
    teste = novidades.get(BASE, headers=admin.HEADERS).json()["test_text"]
    salvar(novidades, **{**teste, "display": "forced"})
    assert publico(novidades)["display"] == "forced"


@pytest.mark.parametrize(
    "invalido",
    [
        {"repo": "sem-barra"},
        {"repo": "dono/../etc"},
        {"repo": "https://evil.example/x"},
        {"display": "sempre"},
        {"body": "x" * 8001},
        {"extra": 1},
    ],
)
def test_configuracao_invalida_e_recusada(novidades, invalido):
    assert salvar(novidades, **invalido).status_code == 422


def test_so_quem_configura_mexe_no_aviso(client):
    assert client.get(BASE).status_code in (401, 403)


def test_erro_ao_trocar_repositorio_nao_vaza_release_do_repositorio_anterior(
    monkeypatch, tmp_path
):
    import asyncio

    import httpx

    monkeypatch.setenv("CAMPUS_TRANSPORT_DATA_DIR", str(tmp_path))
    antiga = whats_new.ReleaseCache(
        checked_at=datetime.now(UTC),
        repo="dono/repo-antigo",
        release=whats_new.Release(tag="v9.9.9", name="Antiga"),
    )
    whats_new.write_cache(antiga)

    class _Falha:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def get(self, _url):
            raise httpx.ConnectError("sem rede")

    monkeypatch.setattr(whats_new.httpx, "AsyncClient", _Falha)
    novo = asyncio.run(whats_new.fetch_release("dono/repo-novo"))
    assert novo.repo == "dono/repo-novo"
    assert novo.release is None
    assert novo.error is not None


def test_callback_de_atualizacao_cancelada_nao_levanta_cancelled_error(
    monkeypatch, tmp_path
):
    import asyncio

    monkeypatch.setenv("CAMPUS_TRANSPORT_DATA_DIR", str(tmp_path))

    async def rodar():
        async def demorado(_repo):
            await asyncio.sleep(10)
            return whats_new.ReleaseCache(checked_at=datetime.now(UTC), repo="a/b")

        monkeypatch.setattr(whats_new, "refresh", demorado)
        whats_new._refreshing = None
        whats_new.refresh_in_background(
            whats_new.WhatsNewConfig(source="release", display="normal", repo="a/b")
        )
        task = whats_new._refreshing
        assert task is not None
        task.cancel()
        await asyncio.sleep(0)
        assert task.cancelled()

    asyncio.run(rodar())


def test_falha_do_github_guarda_o_erro_e_preserva_a_ultima_release(
    monkeypatch, tmp_path
):
    import asyncio

    import httpx

    monkeypatch.setenv("CAMPUS_TRANSPORT_DATA_DIR", str(tmp_path))
    whats_new.write_cache(
        whats_new.ReleaseCache(
            checked_at=datetime.now(UTC) - timedelta(days=2),
            repo="a/b",
            release=whats_new.Release(tag="v0.9"),
        )
    )

    class Quebrado:
        def __init__(self, **_):
            pass

        async def __aenter__(self):
            raise httpx.ConnectError("sem rede")

        async def __aexit__(self, *_):
            return False

    monkeypatch.setattr(httpx, "AsyncClient", Quebrado)
    cache = asyncio.run(whats_new.fetch_release("a/b"))
    assert cache.error and cache.release.tag == "v0.9"
    assert whats_new.is_stale(
        cache.model_copy(update={"checked_at": datetime.now(UTC) - timedelta(hours=2)}),
        "a/b",
        datetime.now(UTC),
    )


def test_modo_teste_e_aceito_e_chega_ao_app(novidades):
    assert (
        salvar(
            novidades,
            source="manual",
            display="test",
            version="v0.0.1",
            title="T",
            body="b",
        ).status_code
        == 200
    )
    assert publico(novidades)["display"] == "test"
