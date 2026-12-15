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
    # transferidos e trancados da movimentação não contam como desligamento
    assert row["desligados"] == [39, 8]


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


def test_formados_por_ingressante_nao_passa_de_cem_e_ignora_ingresso_conjunto():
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
    assert dashboard.ano_referencia == 2024
    # os 5 anos não se somam: vale o último ano fechado (2 cursos de 100 ativos)
    assert dashboard.matriculados == 200
    assert dashboard.ingressantes == 60
    assert dashboard.concluintes == 25
    assert [item.ano for item in dashboard.fluxo_estudantes] == [2023, 2024, 2025]
    assert dashboard.fluxo_estudantes[-1].preliminar is True
