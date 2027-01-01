import re
from types import SimpleNamespace

import pytest

from api.modules.public_subjects.matching import (
    by_closeness,
    initials_pattern,
    numeral,
)


def _subjects(*names):
    return [
        SimpleNamespace(code=f"AAA{index:04d}", name=name)
        for index, name in enumerate(names)
    ]


def _order(q, *names, curriculum=None):
    return [s.name for s in by_closeness(q, _subjects(*names), curriculum)]


def test_numero_em_algarismo_ou_romano_e_o_mesmo():
    assert numeral("2") == numeral("ii") == "2|ii"
    assert numeral("10") == numeral("x") == "10|x"
    assert numeral("11") is numeral("calculo") is None


@pytest.mark.parametrize(
    ("q", "name"),
    [
        ("apc", "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES"),
        ("OAC", "ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES"),
        ("tcc", "Trabalho de Conclusão de Curso 1"),
        ("eda 1", "ESTRUTURAS DE DADOS E ALGORITMOS 1"),
        ("eda i", "ESTRUTURAS DE DADOS E ALGORITMOS 1"),
        ("eda 1", "ESTRUTURAS DE DADOS E ALGORITMOS I"),
        ("esa", "ÉTICA, SOCIEDADE E AMBIENTE"),
    ],
)
def test_sigla_casa_com_as_iniciais(q, name):
    assert re.search(initials_pattern(q), name)


@pytest.mark.parametrize(
    ("q", "name"),
    [
        ("eda 1", "ESTRUTURAS DE DADOS E ALGORITMOS 2"),
        ("apc", "ALGORITMOS E PROGRAMAÇÃO"),
        ("apc", "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES AVANÇADA"),
    ],
)
def test_sigla_nao_casa_com_o_que_sobra_ou_falta(q, name):
    assert not re.search(initials_pattern(q), name)


@pytest.mark.parametrize("q", ["calculo", "apc oac", "mat0025", "(a+)+b", "ab", ""])
def test_texto_comum_nao_vira_sigla(q):
    assert initials_pattern(q) is None


def test_a_mais_parecida_vem_primeiro():
    assert _order(
        "cálculo i",
        "CALCULO DE PROBABILIDADE 1",
        "INTRODUÇÃO AO CÁLCULO 1",
        "CÁLCULO 1",
    ) == [
        "CÁLCULO 1",
        "INTRODUÇÃO AO CÁLCULO 1",
        "CALCULO DE PROBABILIDADE 1",
    ]
    assert _order(
        "estrutura de dados",
        "ALGORITMOS E ESTRUTURA DE DADOS",
        "ESTRUTURAS DE DADOS 1",
        "ESTRUTURAS DE DADOS",
    ) == [
        "ESTRUTURAS DE DADOS",
        "ESTRUTURAS DE DADOS 1",
        "ALGORITMOS E ESTRUTURA DE DADOS",
    ]


def test_sigla_vem_antes_do_pedaco_de_palavra_e_o_docente_por_ultimo():
    assert _order(
        "oac",
        "MATÉRIA DE UM DOCENTE",
        "INTRODUÇÃO À AEROACÚSTICA",
        "ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES",
    ) == [
        "ORGANIZAÇÃO E ARQUITETURA DE COMPUTADORES",
        "INTRODUÇÃO À AEROACÚSTICA",
        "MATÉRIA DE UM DOCENTE",
    ]


def test_no_empate_a_da_matriz_do_aluno_vem_antes():
    names = ("FISICA 1 EXPERIMENTAL", "FISICA 1 PARA BIOLOGIA")
    assert _order("fisica 1", *names) == list(names)
    assert _order("fisica 1", *names, curriculum={"AAA0001"}) == [names[1], names[0]]
    # mas não passa na frente do nome exato
    assert (
        _order("fisica 1", "FISICA 1", "FISICA 1 APLICADA", curriculum={"AAA0001"})[0]
        == "FISICA 1"
    )


def test_codigo_digitado_com_espaco_vem_primeiro():
    subjects = [
        SimpleNamespace(code="MAT0022", name="MATEMATICA 1"),
        SimpleNamespace(code="MAT0025", name="CÁLCULO 1"),
    ]
    assert by_closeness("mat 0025", subjects)[0].code == "MAT0025"
