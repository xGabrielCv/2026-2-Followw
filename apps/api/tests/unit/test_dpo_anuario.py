"""Leitura direta do Anuário do DPO: layout que muda por ano e contas conferidas."""

import importlib.util
import json
from pathlib import Path

import pytest

from api import dpo_anuario, tamburetei

SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "sync_dpo.py"


@pytest.fixture(scope="module")
def sync_dpo():
    spec = importlib.util.spec_from_file_location("sync_dpo", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def table(title: str, rows: list[list[str]]) -> str:
    body = "".join(
        "<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>" for row in rows
    )
    return f"<h3>{title}</h3><table>{body}</table>"


def page(
    *,
    movement_header: list[str],
    movement_row: list[str],
    sexes: list[str],
    active: list[str],
) -> str:
    return (
        "<title>3 Graduação | ANUÁRIO (Versão Preliminar)</title>"
        + table(
            "3.4 Ingresso de alunos e número de formados",
            [
                ["UNIDADE / CURSO", "I1", "I2", "TOTAL", "F1", "F2", "TOTAL"],
                ["Faculdade X", "5", "5", "10", "1", "1", "2"],
                ["Física (B - Integral)", "20", "15", "35", "10", "12", "22"],
            ],
        )
        + table(
            "3.12 Alunos regulares ativos e com trancamento",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "ATIVOS",
                    "TRANCADOS",
                    "TOTAL",
                ],
                ["-", "1º SEM", "2º SEM"],
                ["-", *sexes],
                ["Física (B - Integral)", *active],
            ],
        )
        + table(
            "3.16 Movimentação dos alunos",
            [
                ["UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO", *movement_header],
                ["", "1º SEM", "2º SEM"],
                ["Física (B - Integral)", *movement_row],
            ],
        )
    )


def test_layout_antigo_soma_abandono_desligamento_voluntario_e_outros(sync_dpo):
    html = page(
        movement_header=[
            "Registrado",
            "ABANDONO",
            "DESLIG.VOLUNTÁRIO",
            "OUTROS(1)",
            "TOTAL",
        ],
        movement_row=["100", "110", "1", "0", "30", "2", "4", "1", "135", "113"],
        sexes=["FEM", "MASC"] * 6,
        active=["10", "20", "11", "21", "1", "2", "1", "3", "11", "22", "12", "24"],
    )
    row = next(iter(sync_dpo.parse_edition(html).values()))
    assert row["ingressantes"] == [20, 15, 35]
    assert row["formados"] == [10, 12, 22]
    assert row["ativos"] == [30, 32]
    assert row["trancados"] == [3, 4]
    assert row["registrados"] == [100, 110]
    # abandono (1+0) + desligamento voluntário (30+2) + outros (4+1)
    assert row["desligados"] == [35, 3]


def test_layout_novo_com_coluna_outros_e_desligados(sync_dpo):
    html = page(
        movement_header=["ATIVOS", "DESLIGADOS", "TRANCADOS", "TRANSFERIDOS", "TOTAL"],
        movement_row=["100", "110", "39", "8", "6", "8", "13", "0", "158", "126"],
        sexes=["FEM", "MASC", "OUTROS"] * 2
        + ["FEM", "MASC"] * 2
        + ["FEM", "MASC", "OUTROS"] * 2,
        active=[
            "10",
            "20",
            "0",
            "11",
            "21",
            "0",
            "1",
            "2",
            "1",
            "3",
            "11",
            "22",
            "0",
            "12",
            "24",
            "0",
        ],
    )
    row = next(iter(sync_dpo.parse_edition(html).values()))
    assert row["ativos"] == [30, 32]
    assert row["trancados"] == [3, 4]
    # trancados não contam; transferidos sim (nas edições antigas eles vinham dentro de "Outros")
    assert row["desligados"] == [39 + 13, 8 + 0]


def test_edicao_preliminar_e_titulo(sync_dpo):
    assert (
        "preliminar"
        in sync_dpo.title_of("<title>X (Versão Preliminar)</title>").lower()
    )


def numbers(**kwargs):
    base = {
        "ingressantes": [50, 50, 100],
        "formados": [20, 20, 40],
        "ativos": [400, 410],
        "trancados": [10, 12],
        "registrados": [420, 430],
        "desligados": [20, 10],
    }
    return {**base, **kwargs}


def test_formados_por_ingressante_pode_passar_de_cem_mas_nao_no_ingresso_conjunto():
    normal = dpo_anuario.year_numbers(numbers(), preliminary=False, movement=True)
    assert normal["taxa_sucesso"] == 40.0
    assert normal["taxa_evasao"] == round(30 / 420 * 100, 2)
    assert normal["confiavel"] is True
    # 2 ingressantes e 81 formados (ingresso pela linha ABI): não existe taxa
    joint = dpo_anuario.year_numbers(
        numbers(ingressantes=[0, 2, 2], formados=[48, 33, 81]),
        preliminary=False,
        movement=True,
    )
    assert joint["taxa_sucesso"] is None
    assert joint["confiavel"] is False
    # curso que encolheu: 54 formados para 43 ingressantes é real e aparece
    shrinking = dpo_anuario.year_numbers(
        numbers(ingressantes=[20, 23, 43], formados=[27, 27, 54]),
        preliminary=False,
        movement=True,
    )
    assert shrinking["taxa_sucesso"] == 125.58
    assert shrinking["confiavel"] is True


def test_ano_sem_desligamento_publicado_fica_sem_evasao():
    unpublished = dpo_anuario.year_numbers(numbers(), preliminary=False, movement=False)
    assert unpublished["taxa_evasao"] is None
    assert unpublished["desvinculados"] is None
    preliminary = dpo_anuario.year_numbers(numbers(), preliminary=True, movement=True)
    # edição preliminar usa o 1º semestre e não calcula evasão
    assert preliminary["matriculados"] == 400
    assert preliminary["taxa_evasao"] is None
    assert preliminary["preliminar"] is True


def test_publicacao_da_movimentacao_exige_parcela_minima():
    zeros = [{"registrados": [1000, 1000], "desligados": [0, 0]}]
    some = [{"registrados": [1000, 1000], "desligados": [40, 10]}]
    assert dpo_anuario.movement_published(zeros) is False
    assert dpo_anuario.movement_published(some) is True


def test_painel_soma_so_o_ano_de_referencia(tmp_path, monkeypatch):
    def row(name, enter, grad):
        return {
            "nome": name,
            "grau": "B",
            "turno": "Integral",
            "ingressantes": [0, 0, enter],
            "formados": [0, 0, grad],
            "ativos": [100, 100],
            "trancados": [5, 5],
            "registrados": [100, 100],
            "desligados": [4, 1],
        }

    payload = {
        "schema_version": 2,
        "edicoes": {
            "2023": {
                "preliminar": False,
                "cursos": [row("A", 20, 10), row("B", 30, 12)],
            },
            "2024": {
                "preliminar": False,
                "cursos": [row("A", 25, 11), row("B", 35, 14)],
            },
            "2025": {"preliminar": True, "cursos": [row("A", 1, 1)]},
        },
        "updated_at": "2026-01-01T00:00:00+00:00",
    }
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    snapshot = {
        "courses": [{"slug": "a", "campus": "Darcy Ribeiro", "metricas_historicas": []}]
    }
    monkeypatch.setattr(tamburetei, "_load_snapshot", lambda: snapshot)
    dashboard = tamburetei.dashboard_summary()
    assert dashboard is not None
    assert dashboard.fonte == "anuario-dpo"
    # Prioriza o ano mais novo disponível (mesmo preliminar), preservando evasão do último fechado.
    assert dashboard.ano_referencia == 2025
    assert dashboard.preliminar is True
    assert dashboard.ano_evasao == 2024
    # os 5 anos não se somam: vale apenas o ano de referência (2025: 1 curso de 100 ativos)
    assert dashboard.matriculados == 100
    assert dashboard.ingressantes == 1
    assert dashboard.concluintes == 1
    assert dashboard.evadidos == 10
    assert [item.ano for item in dashboard.fluxo_estudantes] == [2023, 2024, 2025]
    assert dashboard.fluxo_estudantes[-1].preliminar is True


def test_edicao_em_pdf_sem_tabelas_deixa_campos_vazios_em_vez_de_zero():
    # edição em PDF: só ingresso e formados (e nada de ativos/trancados/movimentação)
    row = {
        "nome": "X",
        "grau": "B",
        "turno": "Integral",
        "ingressantes": [0, 0, 50],
        "formados": [0, 0, 30],
    }
    result = dpo_anuario.year_numbers(row, preliminary=False, movement=False)
    assert result["ingressantes"] == 50
    assert result["concluintes"] == 30
    assert result["taxa_sucesso"] == 60.0
    assert result["matriculados"] is None
    assert result["trancados"] is None
    assert result["desvinculados"] is None
    assert result["taxa_evasao"] is None
    assert result["confiavel"] is True
    only_graduates = dpo_anuario.year_numbers(
        {"formados": [0, 0, 7]}, preliminary=False, movement=False
    )
    assert only_graduates["ingressantes"] is None
    assert only_graduates["taxa_sucesso"] is None


def test_painel_nacional_soma_so_o_que_foi_publicado(tmp_path, monkeypatch):
    payload = {
        "edicoes": {
            "2016": {
                "cursos": [
                    {
                        "nome": "A",
                        "grau": "B",
                        "turno": "Integral",
                        "formados": [0, 0, 9],
                    },
                    {
                        "nome": "B",
                        "grau": "B",
                        "turno": "Integral",
                        "formados": [0, 0, 1],
                    },
                ]
            }
        }
    }
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    (flow,) = dpo_anuario.national_flow()
    assert flow["concluintes"] == 10
    assert flow["ingressantes"] is None
    assert flow["matriculados"] is None
    assert flow["taxa_formacao"] is None


def test_resumo_nao_cai_quando_o_ano_novo_sai_sem_um_dos_totais(tmp_path, monkeypatch):
    """Edição nova sem trancados nem ingresso: o resumo sai com o que ela traz."""
    from api import tamburetei

    curso = {
        "nome": "A",
        "grau": "B",
        "turno": "Integral",
        "campus": "Darcy Ribeiro",
        "ativos": [90, 80, 170],
    }
    payload = {"edicoes": {"2026": {"preliminar": True, "cursos": [curso]}}}
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(tamburetei, "SNAPSHOT_PATH", tmp_path / "nao-existe.json")
    resumo = tamburetei.dashboard_summary()
    assert resumo is not None
    assert (resumo.ano_referencia, resumo.matriculados) == (2026, 90)
    assert (resumo.ingressantes, resumo.trancados, resumo.evadidos) == (
        None,
        None,
        None,
    )


def test_tabela_de_bolsas_ainda_vazia_nao_vira_zero(tmp_path, monkeypatch):
    # A edição preliminar traz a tabela de bolsas com zero em todos os cursos da UnB.
    def curso(nome, campus, pcd):
        return {
            "nome": nome,
            "grau": "B",
            "turno": "Integral",
            "campus": campus,
            "ativos": [40, 0, 40],
            "pcd": pcd,
            "bolsas_pesquisa": 0,
        }

    payload = {
        "edicoes": {
            "2025": {
                "cursos": [curso("A", "Darcy Ribeiro", 3), curso("B", "FCTE", 0)],
                "preliminar": True,
            }
        }
    }
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    vazio = tmp_path / "vazio.json"
    vazio.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("DPO_SEED_PATH", str(vazio))

    radar = {r["campus"]: r for r in dpo_anuario.campus_radar(reference_year=2025)}
    # PcD tem número em algum curso, então o zero do outro campus é zero de verdade.
    assert [radar[c]["pcd"] for c in ("Darcy Ribeiro", "FCTE")] == [3, 0]
    assert {item["bolsas_pesquisa"] for item in radar.values()} == {None}
    assert {item["concluintes"] for item in radar.values()} == {None}
    (flow,) = dpo_anuario.national_flow()
    assert (flow["pcd"], flow["bolsas_pesquisa"]) == (3, None)
    (edicao,) = dpo_anuario.editions_overview()
    assert "PcD" in edicao["campos"] and "bolsas de pesquisa" not in edicao["campos"]


def test_semente_historica_e_completada_pelo_arquivo_baixado(tmp_path, monkeypatch):
    def edition(year, graduates, preliminary=False):
        return {
            "preliminar": preliminary,
            "cursos": [
                {
                    "nome": "A",
                    "grau": "B",
                    "turno": "Integral",
                    "ingressantes": [0, 0, 40],
                    "formados": [0, 0, graduates],
                }
            ],
        }

    seed = tmp_path / "semente.json"
    seed.write_text(
        json.dumps({"edicoes": {"2018": edition(2018, 11), "2019": edition(2019, 12)}}),
        encoding="utf-8",
    )
    (tmp_path / "anuario.json").write_text(
        json.dumps(
            {
                "edicoes": {
                    "2019": edition(2019, 99),
                    "2025": edition(2025, 5, preliminary=True),
                },
                "updated_at": "2026-02-01T00:00:00+00:00",
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("DPO_SEED_PATH", str(seed))
    series = dpo_anuario.series_by_key()["A|B|Integral"]
    # a semente dá 2018; o baixado vence em 2019 e acrescenta a edição nova (2025)
    assert sorted(series) == [2018, 2019, 2025]
    assert series[2018]["concluintes"] == 11
    assert series[2019]["concluintes"] == 99
    assert series[2025]["preliminar"] is True
    assert dpo_anuario.updated_at() == "2026-02-01T00:00:00+00:00"
    # sem o arquivo baixado, a semente continua servindo
    (tmp_path / "anuario.json").unlink()
    assert sorted(dpo_anuario.series_by_key()["A|B|Integral"]) == [2018, 2019]


def test_curso_no_anuario_nunca_mistura_anos_do_tamburetei(tmp_path, monkeypatch):
    anuario = {
        "edicoes": {
            "2023": {
                "cursos": [
                    {
                        "nome": "A",
                        "grau": "B",
                        "turno": "Integral",
                        "ingressantes": [0, 0, 50],
                        "formados": [0, 0, 10],
                        "ativos": [100, 100],
                        "trancados": [0, 0],
                    }
                ]
            }
        }
    }
    (tmp_path / "anuario.json").write_text(json.dumps(anuario), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    snapshot = {
        "courses": [
            {
                "slug": "a",
                "nome": "A",
                "metricas_historicas": [
                    {
                        "ano": 2023,
                        "ingressantes": 50,
                        "concluintes": 10,
                        "matriculados": 100,
                        "trancados": 0,
                    },
                    {
                        "ano": 2024,
                        "ingressantes": 20,
                        "concluintes": 40,
                        "taxa_sucesso": 200,
                    },
                ],
            }
        ]
    }
    monkeypatch.setattr(tamburetei, "_load_snapshot", lambda: snapshot)
    monkeypatch.setattr(
        tamburetei, "_match_dpo_course", lambda **_: snapshot["courses"][0]
    )
    detail = tamburetei.course_indicators(
        course_id=1, name="A", shift="Integral", unit_code=None, unit_name=None
    )
    # o Tamburetei tem 2024, o Anuário não: a série fica só com o que o DPO publicou
    assert [m.ano for m in detail.historical_metrics] == [2023]
    assert detail.latest_metrics.ano == 2023


def test_descoberta_de_edicao_nova_tenta_os_dois_enderecos(sync_dpo, monkeypatch):
    monkeypatch.setattr(sync_dpo, "catalog_bases", lambda client: [])
    urls = sync_dpo.candidate_urls(None, 2027)
    assert urls == [
        "https://anuario2027.netlify.app/grad.html",
        "https://anuariounb2027.netlify.app/grad.html",
    ]
    # o catálogo do repositório do DPO acrescenta endereços que fujam do padrão
    monkeypatch.setattr(
        sync_dpo,
        "catalog_bases",
        lambda client: ["https://anuario-2027-novo.netlify.app"],
    )
    assert "https://anuario-2027-novo.netlify.app/grad.html" in sync_dpo.candidate_urls(
        None, 2027
    )
    with pytest.raises(ValueError):
        sync_dpo._validate("https://exemplo.com/grad.html")


def test_curso_sem_historico_no_catalogo_liga_pelo_nome_so_quando_nao_ha_duvida(
    tmp_path, monkeypatch
):
    def row(name, degree, shift):
        return {
            "nome": name,
            "grau": degree,
            "turno": shift,
            "ingressantes": [0, 0, 30],
            "formados": [0, 0, 10],
        }

    payload = {
        "edicoes": {
            "2024": {
                "cursos": [
                    row("Física Computacional", "B", "Integral"),
                    row("Psicologia", "B", "Integral"),
                    row("Psicologia", "ABI", "Integral"),
                    row("Música", "B", "Integral"),
                ]
            }
        }
    }
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    courses = [
        {
            "slug": "fc",
            "nome": "Física Computacional",
            "grau": "Bacharelado",
            "turno": "Diurno",
        },
        {"slug": "psi", "nome": "Psicologia", "grau": "Bacharelado", "turno": "Diurno"},
        # duas habilitações para uma linha do Anuário: ambíguo, não liga
        {"slug": "m1", "nome": "Música", "grau": "Bacharelado", "turno": "Diurno"},
        {"slug": "m2", "nome": "Música", "grau": "Bacharelado", "turno": "Diurno"},
    ]
    assert dpo_anuario.bridge(courses) == {"fc": "Física Computacional|B|Integral"}


def test_ingresso_conjunto_traz_os_numeros_da_area_basica(tmp_path, monkeypatch):
    def row(name, degree, entrants, graduates, active):
        return {
            "nome": name,
            "grau": degree,
            "turno": "Integral",
            "ingressantes": [0, 0, entrants],
            "formados": [0, 0, graduates],
            "ativos": [active, active],
            "trancados": [0, 0],
        }

    payload = {
        "edicoes": {
            "2024": {
                "cursos": [
                    row("Engenharia", "ABI", 466, 0, 973),
                    row("Engenharia de Software", "B", 2, 81, 1140),
                    row("Engenharia Aeroespacial", "B", 6, 33, 315),
                    # ingresso próprio: não entra na área básica
                    row("Engenharia Civil", "B", 69, 30, 500),
                ]
            }
        }
    }
    (tmp_path / "anuario.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("DPO_DATA_DIR", str(tmp_path))
    series = dpo_anuario.series_by_key()
    software = series["Engenharia de Software|B|Integral"][2024]
    assert software["area"] == "Engenharia"
    assert software["cursos_area"] == 2
    assert software["ingressantes_area"] == 466
    assert software["concluintes_area"] == 114
    assert software["matriculados_area"] == 973 + 1140 + 315
    assert software["taxa_sucesso_area"] == round(114 / 466 * 100, 2)
    # o curso sozinho continua sem a razão (2 ingressantes, 81 formados)
    assert software["taxa_sucesso"] is None
    assert "area" not in series["Engenharia Civil|B|Integral"][2024]


def test_parse_edition_extrai_tabelas_ampliadas_com_variacao_de_hifen(sync_dpo):
    html = (
        "<title>3 Graduação | ANUÁRIO ESTATÍSTICO 2026 (Versão Preliminar)</title>"
        + table(
            "3.2 Ingresso nos cursos de graduação pelo vestibular, PAS, ENEM e outras vias",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "VESTIBULAR",
                    "PAS",
                    "ENEM",
                    "TR.OB.",
                    "Total Geral",
                ],
                [
                    "",
                    "1º SEM",
                    "2º SEM",
                    "1º SEM",
                    "2º SEM",
                    "1º SEM",
                    "2º SEM",
                    "1º SEM",
                    "2º SEM",
                ],
                [
                    "Comunicação Social-Jornalismo (B - Integral)",
                    "10",
                    "5",
                    "12",
                    "8",
                    "9",
                    "6",
                    "1",
                    "2",
                    "53",
                ],
            ],
        )
        + table(
            "3.4 Ingresso de alunos e número de formados",
            [
                ["UNIDADE / CURSO", "I1", "I2", "TOTAL", "F1", "F2", "TOTAL"],
                [
                    "Comunicação Social - Jornalismo (B - Integral)",
                    "32",
                    "21",
                    "53",
                    "20",
                    "15",
                    "35",
                ],
            ],
        )
        + table(
            "3.15 Alunos regulares ativos, matrículas e aprovados em disciplinas",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "ALUNOS ATIVOS",
                    "MATRÍCULAS EM DISCIPLINAS",
                    "APROVADOS EM DISCIPLINAS",
                    "REPROVADOS EM DISCIPLINAS",
                    "TRANCADOS EM DISCIPLINAS",
                ],
                ["", "1º SEM", "2º SEM"] * 5,
                [
                    "Comunicação Social - Jornalismo (B - Integral)",
                    "200",
                    "210",
                    "1000",
                    "1000",
                    "750",
                    "750",
                    "150",
                    "150",
                    "100",
                    "100",
                ],
            ],
        )
        + table(
            "3.21 Alunos regulares registrados por cota",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "PPI",
                    "RENDA",
                    "PCD",
                    "ESCOLA PÚBLICA",
                    "TOTAL GERAL",
                ],
                [
                    "Comunicação Social - Jornalismo (B - Integral)",
                    "24",
                    "4",
                    "1",
                    "110",
                    "139",
                ],
            ],
        )
        + table(
            "3.26 Alunos regulares com deficiência (PcD)",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "AUDITIVA",
                    "VISUAL",
                    "TOTAL",
                ],
                ["Comunicação Social - Jornalismo (B - Integral)", "1", "2", "3"],
            ],
        )
        + table(
            "3.27 Bolsas acadêmicas de pesquisa concedidas",
            [
                [
                    "UNIDADE ACADÊMICA / CURSO / HABILITAÇÃO",
                    "REM 1º SEM",
                    "NÃO REM 1º SEM",
                    "REM 2º SEM",
                    "NÃO REM 2º SEM",
                ],
                ["Comunicação Social - Jornalismo (B - Integral)", "4", "2", "5", "1"],
            ],
        )
    )
    parsed = sync_dpo.parse_edition(html)
    assert len(parsed) == 1
    row = next(iter(parsed.values()))
    assert row["ingresso_vias"] == {
        "vestibular": 15,
        "pas": 20,
        "enem": 15,
        "outras": 3,
        "total": 53,
    }
    assert row["disciplinas"] == {
        "matriculas": 2000,
        "aprovados": 1500,
        "reprovados": 300,
        "trancados": 200,
        "taxa_aprovacao": 75.0,
        "taxa_reprovacao": 15.0,
        "taxa_trancamento": 10.0,
    }
    assert row["inclusao"] == {
        "ppi": 24,
        "renda": 4,
        "pcd": 1,
        "escola_publica": 110,
        "total": 139,
    }
    assert row["pcd"] == 3
    assert row["bolsas_pesquisa"] == 12
