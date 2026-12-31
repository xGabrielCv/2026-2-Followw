"""Verificação de links: só endereços públicos e falhas confirmadas viram "quebrado"."""

import httpx
import pytest

from api import link_health


@pytest.mark.parametrize(
    "url",
    [
        "http://www.unb.br",
        "https://localhost/x",
        "https://127.0.0.1/x",
        "https://10.0.0.5/x",
        "https://servidor.local/x",
        "https://usuario:senha@www.unb.br/x",
        "https://semponto/x",
        "https://example.org:8443/x",
        "https://example.org:porta/x",
    ],
)
def test_endereco_interno_ou_inseguro_nunca_e_consultado(url):
    assert link_health.safe_public_url(url) is False


def test_endereco_publico_https_e_aceito():
    assert link_health.safe_public_url("https://www.unb.br/calendario") is True
    assert link_health.safe_public_url("https://localhost./x") is False


@pytest.mark.parametrize(
    ("code", "esperado"),
    [
        (200, "ok"),
        (301, "ok"),
        (403, "incerto"),
        (429, "incerto"),
        (404, "falha"),
        (410, "falha"),
        (503, "falha"),
        (None, "falha"),
    ],
)
def test_classificacao_por_codigo(code, esperado):
    assert link_health.classify(code) == esperado


def test_so_duas_falhas_seguidas_marcam_quebrado():
    primeira = link_health.merge_result(None, "falha", 404, "t1")
    assert primeira["status"] == "falha"
    segunda = link_health.merge_result(primeira, "falha", 404, "t2")
    assert segunda["status"] == "quebrado"
    assert segunda["failures"] == 2


def test_resposta_boa_zera_a_contagem_e_o_aviso():
    quebrado = link_health.merge_result(
        link_health.merge_result(None, "falha", 404, "t1"), "falha", 404, "t2"
    )
    recuperado = link_health.merge_result(quebrado, "ok", 200, "t3")
    assert recuperado["status"] == "ok"
    assert recuperado["failures"] == 0
    assert recuperado["since"] == "t3"


async def test_servidor_sem_internet_nao_culpa_os_links(tmp_path, monkeypatch):
    """Duas rodadas offline marcavam todos como fora do ar e ainda disparavam a notificação."""
    links = {
        "unb_sigaa": "https://sig.unb.br/sigaa",
        "unb_noticias": "https://noticias.unb.br/",
        "monitor_url": "https://github.com/x/y",
    }
    codes: dict[str, int | None] = {}

    async def effective(_db):
        return links

    async def check(_client, url):
        code = codes[url]
        return link_health.classify(code), code

    monkeypatch.setattr(link_health, "RESULT_FILE", tmp_path / "links.json")
    monkeypatch.setattr(link_health, "effective_links", effective)
    monkeypatch.setattr(link_health, "check_url", check)

    codes.update(dict.fromkeys(links.values(), 200))
    online = await link_health.run_check(None)
    codes.update(dict.fromkeys(links.values(), None))
    for _ in range(3):
        await link_health.run_check(None)
    offline = link_health.read_results()
    assert offline["items"] == online["items"]
    assert offline["checked_at"] == online["checked_at"]
    summary = link_health.summarize(offline)
    assert summary["offline_at"] and summary["broken"] == []

    # um site só fora do ar continua contando, e a volta da internet apaga o recado
    codes["https://noticias.unb.br/"] = 200
    for _ in range(2):
        voltou = await link_health.run_check(None)
    assert "offline_at" not in voltou
    assert {i["key"] for i in link_health.summarize(voltou)["broken"]} == {
        "unb_sigaa",
        "monitor_url",
    }


def test_resumo_lista_so_os_quebrados():
    dados = {
        "checked_at": "t",
        "items": {
            "monitor_url": {"status": "quebrado", "url": "https://x.br", "code": 404},
            "automatricula_url": {"status": "ok", "url": "https://y.br", "code": 200},
            "unb_sigaa": {"status": "incerto", "url": "https://z.br", "code": 403},
        },
    }
    resumo = link_health.summarize(dados)
    assert [item["key"] for item in resumo["broken"]] == ["monitor_url"]
    assert resumo["uncertain"] == 1
    assert resumo["total"] == 3


@pytest.mark.parametrize(
    ("endereco", "privado"),
    [
        ("127.0.0.1", True),
        ("10.1.2.3", True),
        ("169.254.169.254", True),
        ("::1", True),
        ("nao-e-ip", True),
        ("8.8.8.8", False),
    ],
)
def test_resolucao_para_rede_interna_e_recusada(endereco, privado):
    assert link_health.is_private_address(endereco) is privado


async def test_redirecionamento_para_destino_interno_e_barrado():
    pedido = httpx.Request("GET", "https://127.0.0.1/segredo")
    with pytest.raises(httpx.UnsupportedProtocol):
        await link_health.guard_request(pedido)
    http_puro = httpx.Request("GET", "http://www.unb.br/")
    with pytest.raises(httpx.UnsupportedProtocol):
        await link_health.guard_request(http_puro)


async def test_quando_head_e_recusado_get_nao_baixa_o_corpo():
    class NoBody(httpx.AsyncByteStream):
        async def __aiter__(self):
            pytest.fail("O verificador só precisa dos cabeçalhos.")
            yield b""

    recorded = []

    def respond(request):
        recorded.append(request.method)
        if request.method == "HEAD":
            return httpx.Response(405)
        return httpx.Response(200, stream=NoBody())

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        assert await link_health.check_url(client, "https://example.org/") == (
            "ok",
            200,
        )
    assert recorded == ["HEAD", "GET"]


async def test_site_que_recusa_o_verificador_mas_atende_navegador_fica_ok():
    recorded = []

    def respond(request):
        recorded.append(
            (request.method, "Mozilla" in request.headers.get("user-agent", ""))
        )
        if "Mozilla" in request.headers.get("user-agent", ""):
            return httpx.Response(200)
        return httpx.Response(405)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        assert await link_health.check_url(client, "https://example.org/") == (
            "ok",
            200,
        )
    assert recorded[-1] == ("GET", True)


async def test_site_que_recusa_ate_o_navegador_continua_sem_confirmacao():
    def respond(request):
        return httpx.Response(403)

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        assert await link_health.check_url(client, "https://example.org/") == (
            "incerto",
            403,
        )


def test_resumo_lista_pendencias_sem_confirmacao_e_verificados():
    resumo = link_health.summarize(
        {
            "checked_at": "2026-12-19T00:00:00+00:00",
            "items": {
                "unb_sigaa": {"status": "ok", "code": 200, "url": "https://a.unb.br/"},
                "unb_noticias": {
                    "status": "incerto",
                    "code": 403,
                    "url": "https://b.unb.br/",
                },
                "unb_moradia": {
                    "status": "quebrado",
                    "code": 404,
                    "url": "https://c.unb.br/",
                },
            },
        }
    )
    assert resumo["total"] == 3
    assert [item["key"] for item in resumo["broken"]] == ["unb_moradia"]
    assert [item["key"] for item in resumo["uncertain_items"]] == ["unb_noticias"]
    assert [item["key"] for item in resumo["ok_items"]] == ["unb_sigaa"]
    assert resumo["uncertain"] == 1
