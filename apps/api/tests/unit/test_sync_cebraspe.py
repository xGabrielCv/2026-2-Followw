"""Coletor do Cebraspe: segurança das URLs, leitura das notas e preservação do que já existe."""

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "sync_cebraspe.py"


@pytest.fixture(scope="module")
def coletor():
    spec = importlib.util.spec_from_file_location("sync_cebraspe", SCRIPT)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


@pytest.mark.parametrize(
    "url",
    [
        "https://www.cebraspe.org.br/pas-unb/publicacoes/",
        "https://cdn.cebraspe.org.br/pas/edital.pdf",
        "https://apis.cebraspe.org.br/cebraspe/x",
        "https://pas.unb.br/prova",
    ],
)
def test_url_oficial_e_aceita(coletor, url):
    coletor.validate_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://www.cebraspe.org.br/x.pdf",
        "https://cebraspe.org.br.malicioso.com/x.pdf",
        "https://malicioso-cebraspe.org.br/x.pdf",
        "https://usuario:senha@cdn.cebraspe.org.br/x.pdf",
        "https://exemplo.com/cebraspe.org.br",
    ],
)
def test_url_fora_da_lista_e_recusada(coletor, url):
    with pytest.raises(ValueError):
        coletor.validate_url(url)


@pytest.mark.parametrize(
    ("celula", "esperado"),
    [
        ("61.705", "61.705"),
        ("-101.981", "-101.981"),
        ("-", None),
        ("---", None),
        ("", None),
        ("abc", None),
        ("12", None),
    ],
)
def test_nota_vazia_ou_ilegivel_nao_vira_zero(coletor, celula, esperado):
    assert coletor._clean_score(celula) == esperado


@pytest.mark.parametrize(
    ("texto", "esperado"),
    [
        ("Ceilândia", "FCE"),
        ("Gama - FCTE", "FCTE"),
        ("Planaltina", "FUP"),
        ("Darcy Ribeiro", "Darcy Ribeiro"),
    ],
)
def test_campus_do_boletim_vira_sigla_canonica(coletor, texto, esperado):
    assert coletor._canonical_campus(texto) == esperado


def test_hash_ignora_data_mas_muda_com_o_conteudo(coletor):
    base = {"ciclos": {"2023-2025": [1, 2]}}
    a = coletor.canonical_hash({**base, "updated_at": "ontem"})
    b = coletor.canonical_hash({**base, "updated_at": "hoje", "content_hash": "x"})
    assert a == b
    assert a != coletor.canonical_hash({"ciclos": {"2023-2025": [1, 3]}})


def test_copias_de_seguranca_mantem_so_as_ultimas(coletor, tmp_path):
    alvo = tmp_path / "catalog.json"
    alvo.write_text("{}", encoding="utf-8")
    pasta = tmp_path / "backups"
    pasta.mkdir()
    for nome in ("20250101", "20250102", "20250103"):
        (pasta / f"catalog-{nome}T000000Z.json").write_text("{}", encoding="utf-8")
    coletor.rotate_backups(alvo, pasta, keep=2)
    restantes = sorted(p.name for p in pasta.glob("catalog-*.json"))
    assert len(restantes) == 2
    assert "catalog-20250101T000000Z.json" not in restantes


def test_catalogo_ilegivel_e_tratado_como_vazio(coletor, tmp_path):
    arquivo = tmp_path / "catalog.json"
    assert coletor.load_existing(arquivo) == {}
    arquivo.write_text("não é json", encoding="utf-8")
    assert coletor.load_existing(arquivo) == {}
    arquivo.write_text("[1, 2]", encoding="utf-8")
    assert coletor.load_existing(arquivo) == {}
