"""Desempate stateless de menções conflitantes pelo histórico, sem persistência pessoal."""

from sigaa_client import Grade, Transcript, TranscriptComponent, TranscriptStatus

from api.modules.classrooms.service import _resolve_grade_conflicts


def test_resolve_conflito_por_turma_quando_historico_confirma_mencao_unica():
    transcript = Transcript(
        curriculum_code="6360/2",
        valid_from="2024.2",
        components=(
            TranscriptComponent(
                code="FGA0146",
                hours=60,
                classroom_number="01",
                status=TranscriptStatus.APR,
                grade=Grade.MS,
                semester="2026.2",
            ),
            TranscriptComponent(
                code="FGA0146",
                hours=60,
                classroom_number="02",
                status=TranscriptStatus.TRANC,
                grade=None,
                semester="2026.2",
            ),
        ),
    )
    conflitos = {("FGA0146", "2026.2"): frozenset({Grade.MS, None})}
    assert _resolve_grade_conflicts(transcript, conflitos) == {
        ("FGA0146", "2026.2", "01"): Grade.MS
    }


def test_ignora_conflito_quando_historico_contradiz_ou_nao_informa_turma():
    transcript = Transcript(
        curriculum_code="6360/2",
        valid_from=None,
        components=(
            TranscriptComponent(
                code="FGA0146",
                hours=60,
                classroom_number=None,
                status=TranscriptStatus.APR,
                grade=Grade.SS,
                semester="2026.2",
            ),
            TranscriptComponent(
                code="FGA0158",
                hours=60,
                classroom_number="01",
                status=TranscriptStatus.APR,
                grade=Grade.MM,
                semester="2026.2",
            ),
            TranscriptComponent(
                code="FGA0158",
                hours=60,
                classroom_number="01",
                status=TranscriptStatus.REP,
                grade=Grade.MI,
                semester="2026.2",
            ),
            TranscriptComponent(
                code="FGA0160",
                hours=60,
                classroom_number="01",
                status=TranscriptStatus.APR,
                grade=Grade.SS,
                semester="2026.2",
            ),
        ),
    )
    conflitos = {
        ("FGA0146", "2026.2"): frozenset({Grade.SS, Grade.MM}),
        ("FGA0158", "2026.2"): frozenset({Grade.MM, Grade.MI}),
        ("FGA0160", "2026.2"): frozenset({Grade.MS, None}),
    }
    assert _resolve_grade_conflicts(transcript, conflitos) == {}
