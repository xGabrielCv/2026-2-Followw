from uuid import uuid4

import pytest

from api.modules.recommendations.ranking import (
    Component,
    CurriculumInfo,
    chain_length,
    components_by_code,
    descendants,
    student_curriculum,
    target_period,
)

FLOW = [
    Component(subject_code=code, kind="required", period=period)
    for code, period in (("A", 1), ("B", 1), ("C", 2), ("D", 2))
]


@pytest.mark.parametrize(
    ("done", "expected"),
    [
        (set(), 1),
        ({"A"}, 2),
        ({"A", "C"}, 2),
        ({"A", "B", "C"}, 2),
        ({"A", "B", "C", "D"}, 3),
    ],
)
def test_periodo_alvo_pela_metade_e_pela_conclusao(done, expected):
    assert target_period(components_by_code(FLOW), done, set()) == expected


def test_periodo_alvo_apos_mediana_inferior_das_matriculadas_e_duplicadas():
    flow = components_by_code(
        [
            Component(subject_code=code, kind="required", period=period)
            for code, period in (("A", 2), ("B", 4), ("C", 4), ("D", 6), (" a ", 8))
        ]
        + [Component(subject_code="A", kind="optional", period=0)]
    )
    assert flow["A"].period == 2
    assert target_period(flow, set(), {"A", "B", "C", "D"}) == 5
    optional = [Component(subject_code="X", kind="optional", period=0)]
    assert target_period(components_by_code(optional), set(), set()) is None


def test_cadeias_toleram_pre_requisitos_ciclicos():
    graph = {"A": {"B"}, "B": {"A", "C"}}
    assert chain_length("A", graph) == 2
    assert descendants("A", graph) == {"B", "C"}


def test_matriz_do_aluno_e_a_que_fecha_com_a_carga_total_dele():
    """Quem entrou antes da revisão segue na matriz antiga, mesmo que só a nova esteja ativa."""
    nova = CurriculumInfo(
        id=uuid4(),
        sigaa_id=2,
        code="6360/2",
        valid_from="2024.2",
        shift="D",
        total_workload=3525,
    )
    antiga = CurriculumInfo(
        id=uuid4(),
        sigaa_id=1,
        code="6360/1",
        valid_from="2017.1",
        shift="D",
        active=False,
        total_workload=3480,
    )
    opcoes = [nova, antiga]
    assert student_curriculum(opcoes, "2025.1", "DIURNO", 3480) == antiga
    assert student_curriculum(opcoes, "2025.1", "DIURNO", 3525) == nova
    assert student_curriculum(opcoes, "2025.1", "DIURNO", None) == nova
    assert student_curriculum(opcoes, "2025.1", "DIURNO", 9999) == nova


def test_matriz_antiga_sem_turno_nao_e_excluida_pela_nova_com_turno():
    nova = CurriculumInfo(
        id=uuid4(),
        sigaa_id=2,
        code="6360/2",
        valid_from="2024.1",
        shift="D",
        total_workload=3525,
    )
    antiga_sem_turno = CurriculumInfo(
        id=uuid4(),
        sigaa_id=1,
        code="6360/1",
        valid_from="2017.1",
        shift=None,
        active=False,
        total_workload=3480,
    )
    historico = CurriculumInfo(
        id=uuid4(),
        sigaa_id=3,
        code="6360/0",
        valid_from="2008.1",
        shift=None,
        active=False,
        total_workload=3300,
    )
    opcoes = [nova, antiga_sem_turno, historico]
    assert student_curriculum(opcoes, "2021.2", "DIURNO", 3480) == antiga_sem_turno
    assert student_curriculum(opcoes, "2021.2", "DIURNO", None) == antiga_sem_turno
    assert student_curriculum(opcoes, "2025.1", "DIURNO", 3480) == antiga_sem_turno
    assert student_curriculum(opcoes, "2025.1", "DIURNO", None) == nova
