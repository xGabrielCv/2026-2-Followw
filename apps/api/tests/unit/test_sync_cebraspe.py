"""Coletor do Cebraspe: segurança das URLs, leitura das notas e preservação do que já existe."""

import importlib.util
import json
import types
from pathlib import Path

import pytest
from pypdf.errors import PdfReadError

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


class _Pagina:
    def __init__(self, linhas):
        self.texto = "\n".join(linhas)

    def extract_text(self, extraction_mode="plain"):
        return self.texto


@pytest.fixture
def boletim(coletor, monkeypatch):
    """Um boletim com o texto já posicionado, como o leitor de PDF devolve."""

    def montar(*paginas: list[str]):
        leitor = types.SimpleNamespace(pages=[_Pagina(linhas) for linhas in paginas])
        monkeypatch.setattr(coletor, "PdfReader", lambda _: leitor)

    return montar


COLUNAS = 20
TITULOS = (
    " " * 58
    + "Sistema de Cotas para negros".ljust(40)
    + "Escolas Públicas  Renda ≤ 1,5 salário mínimo  PPI"
)


def _linha(esquerda, *notas, inicio=60, passo=12):
    texto = esquerda.ljust(inicio)
    for nota in notas:
        texto += nota.center(passo)
    return texto


def _cabecalho(esquerda):
    titulos = _linha(esquerda, *["Mín.", "Máx."] * (COLUNAS // 2))
    return ["Argumentos mínimos e máximos", TITULOS, titulos]


def _notas(minimo, maximo):
    return [minimo, maximo, "-", "-", minimo, maximo] + ["-"] * (COLUNAS - 6)


def test_curso_com_coluna_de_campus_fica_com_o_proprio_campus(coletor, boletim):
    """O campus quebra em linhas e escorria para o curso de baixo, que sumia do histórico."""
    boletim(
        [
            *_cabecalho("  Campus         Turno        Curso"),
            _linha(
                "  Campus         Diurno       Terapia Ocupacional",
                *_notas("-8.712", "19.322"),
            ),
            "  UnB                         (Bacharelado)",
            "  Ceilândi",
            "  a (FCE)",
            _linha(
                "  Campus         Diurno       Engenharias –",
                *_notas("3.555", "62.949"),
            ),
            "  UnB                         Aeroespacial / Eletrônica /",
            "  Gama                        Software",
            "  (FGA)                       (Bacharelados)**",
            _linha(
                "  Campus         Noturn       História", *_notas("4.468", "99.466")
            ),
            "  Darcy          o            (Bacharelado/Licenciat",
            "  Ribeiro                     ura)",
        ],
        # a página seguinte vem duas colunas para a esquerda, sem cabeçalho
        [
            _linha(
                "Campus         Diurno       Medicina",
                *_notas("164.861", "190.742"),
            ),
            "Darcy                       (Bacharelado)",
            "Ribeiro",
            _linha(
                "Campus         Noturn       Ciências Naturais",
                *_notas("-76.854", "-20.469"),
            ),
            "UnB            o            (Licenciatura)",
            "Planalti",
            "na (FUP)",
            "* Cursos que exigem a Certificação de Habilidade Específica,",
            "  obtida no Campus UnB Gama (FGA) Diurno",
        ],
    )
    lido = coletor.extract_boletim_cutoffs(b"", mode="pas", source_url="")
    assert [
        (r["nome"], r["campus"], r["turno"], r["grau"], r["pagina"])
        for r in lido["records"]
    ] == [
        ("Terapia Ocupacional", "FCE", "Diurno", "Bacharelado", 1),
        (
            "Engenharias – Aeroespacial / Eletrônica / Software",
            "FCTE",
            "Diurno",
            "Bacharelado",
            1,
        ),
        ("História", "Darcy Ribeiro", "Noturno", "Bacharelado/Licenciatura", 1),
        ("Medicina", "Darcy Ribeiro", "Diurno", "Bacharelado", 2),
        ("Ciências Naturais", "FUP", "Noturno", "Licenciatura", 2),
    ]
    assert lido["records"][1]["ingressoConjunto"] is True
    assert [cota["sistema"] for cota in lido["modalidades"]] == [
        "Sistema de Cotas para Negros",
        "Escolas Públicas · Renda ≤ 1,5 SM · PcD PPI",
    ]


def test_nota_quebrada_na_celula_e_lida_de_cima_para_baixo(coletor, boletim):
    boletim(
        [
            *_cabecalho("  Campus             Turno        Curso"),
            _linha(
                "  Campus UnB",
                "-",
                "",
                "-",
                "-",
                "",
            ),
            _linha(
                "  — Darcy            Diurno       Agronomia",
                "205.95",
                "93.755",
                "12.10",
                "7.00",
                *["-"] * 16,
            ),
            _linha(
                "  Ribeiro                         (Bacharelado)", "5", "", "5", "0"
            ),
            # a virada da página cortou a última casa
            _linha(
                "  Campus UnB         Noturno      Direito",
                "129.19",
                "290.640",
                *["-"] * 18,
            ),
            "  — Darcy Ribeiro                 (Bacharelado)",
        ],
    )
    agronomia, direito = coletor.extract_boletim_cutoffs(
        b"", mode="vestibular", source_url=""
    )["records"]
    primeira, segunda = list(agronomia["cotas"].values())
    assert (primeira["minimo"], primeira["maximo"]) == ("-205.955", "93.755")
    assert (segunda["minimo"], segunda["maximo"]) == ("-12.105", "-7.000")
    assert next(iter(direito["cotas"].values())) == {
        "minimo": None,
        "maximo": "290.640",
        "observacao": None,
    }


def test_nome_que_termina_na_linha_de_baixo_nao_suja_o_curso_seguinte(coletor, boletim):
    """Sem isto o corte de Medicina sumia: o nome virava "enciatura) Medicina"."""
    boletim(
        [
            *_cabecalho("  Curso                              Turno"),
            " " * 40 + "Campus UnB — Darcy Ribeiro (Plano Piloto) / DF",
            _linha(
                "  Psicologia (Bacharelado /          Diurno",
                *_notas("80.474", "117.229"),
            ),
            "  Licenciatura / Psicólogo)",
            _linha(
                "  Medicina (Bacharelado)             Diurno",
                *_notas("164.861", "190.742"),
            ),
            "  Língua Espanhola e Literatura",
            _linha(
                "  Espanhola e Hispano-Americana      Noturno",
                *_notas("-55.012", "-5.413"),
            ),
            "  (Licenciatura)",
        ],
    )
    lido = coletor.extract_boletim_cutoffs(b"", mode="pas", source_url="")["records"]
    assert [
        (
            r["nome"],
            r["turno"],
            r["minimo"] or next(iter(r["cotas"].values()))["minimo"],
        )
        for r in lido
    ] == [
        ("Psicologia", "Diurno", "80.474"),
        ("Medicina", "Diurno", "164.861"),
        (
            "Língua Espanhola e Literatura Espanhola e Hispano-Americana",
            "Noturno",
            "-55.012",
        ),
    ]


def test_campus_do_titulo_e_conferido_com_as_outras_tabelas(coletor, boletim):
    """No boletim de 2018–2020 o próprio PDF pôs cursos sob o título do campus errado."""
    boletim(
        [
            "Cursos com vagas não preenchidas",
            "  Campus                      Curso                        Vagas",
            "Campus UnB Gama             Engenharias – Eletrônica /",
            "(FGA)                       Software (Bacharelados)**          280   243   37",
            "Campus Darcy Ribeiro        Farmácia (Bacharelado)              30    27    3",
        ],
        [
            "Demanda",
            " Campus UnB —",
            " Ceilândia / DF",
            " Diurno",
            " Farmácia (Bacha-     2      8         4.00",
            " relado)",
            " Total - FCE          14     68        4,86",
            " Campus UnB —",
            " Darcy Ribeiro",
            " (Plano Piloto) /",
            " DF",
            " Diurno",
            " Artes Visuais        1      3         3.00",
            " (Licenciatura)*",
        ],
    )

    def registro(nome, campus):
        return {
            "nome": nome,
            "campus": campus,
            "turno": "Diurno",
            "ingressoConjunto": False,
        }

    certos = coletor.settle_campuses(
        [
            registro("Artes Visuais", "FCTE"),
            registro("Engenharias – Eletrônica / Software", "Darcy Ribeiro"),
            registro("Farmácia", "FCE"),
            registro("Museologia", "Darcy Ribeiro"),
        ],
        coletor.campuses_by_course(b""),
    )
    assert [(r["campus"], r["ingressoConjunto"]) for r in certos] == [
        ("Darcy Ribeiro", False),
        ("FCTE", True),
        ("FCE", False),
        ("Darcy Ribeiro", False),
    ]
    # a tabela de vagas sozinha só lista parte dos cursos: não muda nada
    assert coletor.settle_campuses(
        [registro("Farmácia", "FCE")], {("farmacia", ""): {"Darcy Ribeiro"}}
    ) == [registro("Farmácia", "FCE")]


@pytest.mark.parametrize(
    ("cabecalho", "sistema", "quem"),
    [
        (
            "Renda ≤ 1,5 salário mínimo  PPI  Não PPI",
            "Escolas Públicas · Renda ≤ 1,5 SM · PPI",
            "pardo ou indígena",
        ),
        (
            "Renda ≤ 1,0 salário mínimo  PPIQ  Não PPIQ",
            "Escolas Públicas · Renda ≤ 1 SM · PPIQ",
            "pardo, indígena ou quilombola",
        ),
        # cabeçalho ilegível: não inventa o valor
        ("Curso", "Escolas Públicas · Renda ≤ SM · PPIQ", "quilombola"),
    ],
)
def test_cota_leva_o_limite_de_renda_do_proprio_boletim(
    coletor, cabecalho, sistema, quem
):
    textos = coletor._quota_texts("ep_baixa_ppi", cabecalho)
    assert textos["sistema"] == sistema
    assert textos["descricao"].endswith(quem)
    assert coletor._quota_texts("negros", cabecalho) == {
        "id": "negros",
        "sistema": "Sistema de Cotas para Negros",
        "descricao": "Cotas para candidatos negros",
    }


@pytest.fixture
def rodada(coletor, monkeypatch, tmp_path):
    """Uma sincronização com um boletim de cada processo já guardado e a leitura escolhida."""
    url = "https://cdn.cebraspe.org.br/boletim.pdf"

    def rodar(leitura, ler):
        guardado = {
            "url": url,
            "leitura": leitura,
            "status": "ok",
            "registros": [{"nome": "guardado", "campus": "FCE", "turno": "Diurno"}],
        }
        (tmp_path / "catalog.json").write_text(
            json.dumps(
                {
                    "schema_version": coletor.SCHEMA_VERSION,
                    "pas_cycles": [{"ciclo": "2023–2025", **guardado}],
                    "vestibular_editions": [
                        {"edicao": "2026", "ano": 2026, **guardado}
                    ],
                }
            ),
            encoding="utf-8",
        )
        descoberto = {
            "pas": [("2023–2025", url)],
            "vestibular": [(2026, url)],
            "enem": [],
            "subprogramas_pas": [],
        }
        monkeypatch.setattr(coletor, "discover_sources", lambda *_: descoberto)
        monkeypatch.setattr(coletor, "fetch_bytes", lambda *_: b"")
        monkeypatch.setattr(coletor, "campuses_by_course", lambda _: {})
        monkeypatch.setattr(coletor, "extract_boletim_vacancies", lambda *_, **__: {})
        monkeypatch.setattr(coletor, "extract_boletim_cutoffs", ler)
        assert coletor.sync(tmp_path) == 0
        gravado = json.loads((tmp_path / "catalog.json").read_text(encoding="utf-8"))
        return [
            item["registros"][0]["nome"]
            for item in gravado["pas_cycles"] + gravado["vestibular_editions"]
        ]

    return rodar


def _lido(*nomes):
    registros = [{"nome": n, "campus": "FCE", "turno": "Diurno"} for n in nomes]
    return {
        "status": "ok" if nomes else "sem_tabela_corte",
        "records": registros,
        "modalidades": [],
        "observacao": "",
        "stats": [],
    }


def test_boletim_guardado_por_leitura_antiga_e_lido_de_novo(coletor, rodada):
    ler = lambda *_, **__: _lido("relido")
    assert rodada(coletor.READING_VERSION - 1, ler) == ["relido", "relido"]
    assert rodada(None, ler) == ["relido", "relido"]
    assert rodada(coletor.READING_VERSION, ler) == ["guardado", "guardado"]


def test_boletim_ilegivel_nao_apaga_o_que_estava_guardado(coletor, rodada):
    def corrompido(*_, **__):
        raise PdfReadError("EOF marker not found")

    assert rodada(None, corrompido) == ["guardado", "guardado"]
    assert rodada(None, lambda *_, **__: _lido()) == ["guardado", "guardado"]
