import json
from datetime import datetime

import pytest
from bs4 import BeautifulSoup

from sigaa_client.config import SIGAA_BASE_URL
from sigaa_client.exceptions import SigaaParseError
from sigaa_client.utils.parsing import (
    institutional_email,
    lookup_key,
    parse_datetime,
    parse_hours,
    to_markdown,
)


@pytest.mark.parametrize(
    "value,expected",
    [
        ("  CEILÂNDIA ", "ceilandia"),
        ("Gama: Engenharia", "gama: engenharia"),
        ("  COMPILAÇÃO\tDE\nPROGRAMAS ", "compilacao de programas"),
        ("Straße", "strasse"),
        (" \t", ""),
        ("", ""),
    ],
)
def test_lookup_key_ignora_acento_caixa_e_espacos(value, expected):
    assert lookup_key(value) == expected


@pytest.mark.parametrize(
    "value,expected",
    [("60h", 60), (" 30 H ", 30), ("0h", 0), ("-", None), ("60", None), ("", None)],
)
def test_parse_hours_le_a_carga_horaria(value, expected):
    assert parse_hours(value) == expected


@pytest.mark.parametrize(
    "email,expected",
    [
        ("docente@unb.br", "docente@unb.br"),
        ("docente@mat.unb.br", "docente@mat.unb.br"),
        ("DOCENTE@CIC.UNB.BR", "DOCENTE@CIC.UNB.BR"),
        ("  docente@unb.br  ", "docente@unb.br"),
        ("docente@gmail.com", None),
        ("docente@hotmail.com", None),
        ("docente@fakeunb.br", None),
        ("docente@unb.br.com", None),
        ("@unb.br", None),
        ("unb.br", None),
        ("", None),
        (None, None),
    ],
)
def test_institutional_email_filtra_enderecos_fora_da_unb(email, expected):
    assert institutional_email(email) == expected


def _markdown(html: str) -> str | None:
    node = BeautifulSoup(f"<div>{html}</div>", "lxml").div
    assert node is not None
    return to_markdown(node)


def test_markdown_mantem_paragrafos_negrito_e_listas():
    html = """
    <p style="text-align: justify;">Prezados(as) <strong>estudantes</strong>,</p>
    <ul><li>um</li><li>dois</li></ul>
    <p>Prof. Fulano<br>Universidade de Brasília</p>
    """

    assert _markdown(html) == (
        "Prezados(as) **estudantes**,\n\n- um\n- dois\n\n"
        "Prof. Fulano\\\nUniversidade de Brasília"
    )


def test_markdown_descarta_paragrafos_vazios_e_quebras_soltas():
    html = """
    <p><br>Link abaixo</p>
    <p>Sala: <b>T01</b><br><br></p>
    <p>&nbsp;</p><p>&nbsp;</p>
    """

    assert _markdown(html) == "Link abaixo\n\nSala: **T01**"


def test_markdown_deixa_links_absolutos_e_sem_titulo():
    html = """
    <p><a href="/sigaa/verArquivo?idArquivo=1" title="anexo">Plano</a></p>
    <p><a href="https://chat.whatsapp.com/abc" title="Grupo">https://chat.whatsapp.com/abc</a></p>
    """

    assert _markdown(html) == (
        f"[Plano]({SIGAA_BASE_URL}/sigaa/verArquivo?idArquivo=1)\n\n"
        "<https://chat.whatsapp.com/abc>"
    )


@pytest.mark.parametrize(
    "html,expected",
    [
        ("<b>A</b><span><strong>B</strong></span><b>C</b>", "**ABC**"),
        ("<b>A</b> <b>B</b>", "**A** **B**"),
        ("<p><b>A</b></p><p><b>B</b></p>", "**A**\n\n**B**"),
    ],
)
def test_markdown_normaliza_negritos_sem_unir_palavras_ou_paragrafos(html, expected):
    assert _markdown(html) == expected


def test_markdown_de_html_vazio_e_none():
    assert _markdown("<p>&nbsp;</p><br>") is None


def test_quebra_markdown_nao_duplica_barras_ao_serializar_json():
    content = _markdown(
        "<p>🎥 <b>Filme:</b> Exemplo<br>📅 <b>Data:</b> 15/10<br>📍 Local: FCTE</p>"
    )
    assert content == "🎥 **Filme:** Exemplo\\\n📅 **Data:** 15/10\\\n📍 Local: FCTE"
    decoded = json.loads(json.dumps({"content": content}))
    assert decoded["content"] == content
    assert "\\\\" not in decoded["content"]


def test_markdown_nao_gera_link_nem_imagem_executavel():
    html = (
        '<p><a href="javascript:alert(1)">aqui</a> <a href=" JavaScript:x">ali</a> '
        '<a href="mailto:prof@unb.br">e-mail</a><img alt="x" src="data:text/html,oi"></p>'
    )

    assert _markdown(html) == "aqui ali [e-mail](mailto:prof@unb.br)"


def test_parse_datetime_le_data_do_sigaa():
    assert parse_datetime("10/08/2026 15:24", "%d/%m/%Y %H:%M", "da notícia") == (
        datetime(2026, 8, 10, 15, 24)
    )


def test_parse_datetime_invalido_e_barulhento():
    with pytest.raises(SigaaParseError, match="do extrato do RU"):
        parse_datetime("ontem", "%d/%m/%Y %H:%M", "do extrato do RU")


def test_horario_com_um_intervalo_perde_as_datas_e_com_varios_as_guarda():
    from sigaa_client.utils.parsing import schedule_code

    assert schedule_code("35M5 35T1 (10/08/2026 - 14/12/2026)") == "35M5 35T1"
    assert schedule_code("") is None
    esperado = (
        "2N1234 345N123 (11/01/2027 - 15/01/2027), 2345N123 (18/01/2027 - 22/01/2027)"
    )
    # as telas do SIGAA separam os trechos de formas diferentes; o texto precisa sair igual
    for texto in (
        "2N1234 345N123 (11/01/2027 - 15/01/2027), 2345N123 (18/01/2027 - 22/01/2027)",
        "2N1234 345N123 (11/01/2027 - 15/01/2027) ,  2345N123 (18/01/2027 - 22/01/2027) ",
        "2N1234 345N123(11/01/2027 -  15/01/2027) 2345N123 ( 18/01/2027 - 22/01/2027)",
    ):
        assert schedule_code(texto) == esperado
    # o mesmo intervalo repetido é um horário comum
    assert (
        schedule_code("2M12 (11/01/2027 - 15/01/2027) 3M12 (11/01/2027 - 15/01/2027)")
        == "2M12 3M12"
    )


def test_regex_de_historico_nao_trava_em_marcadores_repetidos():
    import time

    from sigaa_client.private.transcript import _CUMP_ROW_RE

    t0 = time.perf_counter()
    assert _CUMP_ROW_RE.match("*" * 40 + "!") is None
    assert (time.perf_counter() - t0) < 0.05
    match = _CUMP_ROW_RE.match("2025.1 * # FGA0030 ESTRUTURAS 60h CUMP")
    assert match is not None and match["code"] == "FGA0030"


def test_grafico_invalido_e_host_externo_levantam_sigaa_parse_error():
    from bs4 import BeautifulSoup

    from sigaa_client.exceptions import SigaaParseError
    from sigaa_client.private.classrooms import _chart_source
    from sigaa_client.private.statistics_chart import legend_percentages

    with pytest.raises(SigaaParseError, match="inválido"):
        legend_percentages(b"not-a-png")
    soup = BeautifulSoup(
        '<div id="conteudo"><img src="https://evil.example/a.png"></div>', "lxml"
    )
    with pytest.raises(SigaaParseError, match="fora do domínio"):
        _chart_source(soup)
    ok = BeautifulSoup(
        '<div id="conteudo"><img src="/sigaa/estatisticas.png"></div>', "lxml"
    )
    assert _chart_source(ok) == "https://sigaa.unb.br/sigaa/estatisticas.png"


def test_find_qr_code_ignora_imagem_sem_objeto_pil(monkeypatch):
    from types import SimpleNamespace

    from sigaa_client.utils import pdf as pdf_mod

    fake_reader = SimpleNamespace(
        pages=[SimpleNamespace(images=[SimpleNamespace(image=None)])]
    )
    monkeypatch.setattr(pdf_mod, "PdfReader", lambda _: fake_reader)
    assert pdf_mod.find_qr_code(b"%PDF-1.4") is None


def test_sync_dpo_e_cebraspe_bloqueiam_redirect_fora_da_allowlist():
    import importlib.util
    from pathlib import Path

    import httpx

    root = Path(__file__).resolve().parents[3]
    for name, url in (
        ("sync_dpo", "https://anuario2025.netlify.app/grad.html"),
        ("sync_cebraspe", "https://www.cebraspe.org.br/pas/"),
    ):
        spec = importlib.util.spec_from_file_location(
            name, root / "scripts" / f"{name}.py"
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        fn = mod.fetch if name == "sync_dpo" else mod.fetch_bytes
        transport = httpx.MockTransport(
            lambda _: httpx.Response(
                302, headers={"Location": "https://evil.example/pwn"}
            )
        )
        with (
            httpx.Client(transport=transport, follow_redirects=False) as client,
            pytest.raises(ValueError, match="permitido|insegura"),
        ):
            fn(client, url)
