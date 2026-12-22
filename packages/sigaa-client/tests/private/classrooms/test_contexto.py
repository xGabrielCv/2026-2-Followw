import pytest

from sigaa_client.exceptions import ClassroomUnavailable, SigaaParseError
from sigaa_client.private.classrooms import (
    Classrooms,
    _assert_context,
    _parse_history,
)

from ...fakes import HISTORY, HISTORY_FORM, SharedSession

PARTICIPANTS = """
<html><body>
<fieldset><legend> Docentes (1)</legend></fieldset>
<table class="participantes"><tr>
  <td valign="top"><strong>NOME DOCENTE</strong></td>
</tr></table>
<fieldset><legend> Discentes (1)</legend></fieldset>
<table class="participantes"><tr>
  <td valign="top"><strong>NOME DISCENTE</strong></td>
</tr></table>
</body></html>
"""

CONTEXT = (
    "<script>var nomeTurma = \"<div style='padding:10px'>"
    'Turma: FGA0146 - ESTRUTURAS DE DADOS 1 (2026.2 - T01)</div>";</script>'
)

OTHER_CONTEXT = CONTEXT.replace(
    "FGA0146 - ESTRUTURAS DE DADOS 1 (2026.2 - T01)",
    "FGA0158 - ORIENTAÇÃO A OBJETOS (2025.2 - T02)",
)


async def test_turma_trocada_por_outro_uso_da_sessao_e_reaberta():
    session = SharedSession(
        PARTICIPANTS + OTHER_CONTEXT, PARTICIPANTS + CONTEXT, history=HISTORY_FORM
    )

    membros = await Classrooms(session).list_classroom_members("AAA")  # type: ignore[arg-type]

    assert len(membros) == 2
    assert session.entries == 2


async def test_turma_sempre_trocada_desiste_barulhenta():
    session = SharedSession(*[PARTICIPANTS + OTHER_CONTEXT] * 3, history=HISTORY_FORM)

    with pytest.raises(SigaaParseError):
        await Classrooms(session).list_classroom_members("AAA")  # type: ignore[arg-type]
    assert session.entries == 3


def test_contexto_confere_codigo_numero_e_semestre():
    turma = _parse_history(HISTORY)["AAA"]

    _assert_context(CONTEXT, turma)

    with pytest.raises(SigaaParseError):
        _assert_context(CONTEXT.replace("T01", "T02"), turma)


@pytest.mark.parametrize("semestre_historico", ["2020", "2020.0"])
async def test_turma_anual_sem_periodo_no_cabecalho_valida_contexto(semestre_historico):
    historico = (
        HISTORY_FORM.replace("2026.2", semestre_historico)
        .replace("FGA0146", "FCE0206")
        .replace(">01<", ">A<")
    )
    contexto = (
        "<script>var nomeTurma = \"<div style='padding:10px'>"
        'Turma: FCE0206 - EPIDEMIOLOGIA ANAL&#205;TICA (2020 - TA)</div>";</script>'
    )
    session = SharedSession(PARTICIPANTS + contexto, history=historico)

    membros = await Classrooms(session).list_classroom_members("AAA")  # type: ignore[arg-type]

    assert {m.name for m in membros} == {"NOME DOCENTE", "NOME DISCENTE"}
    assert session.entries == 1


async def test_erro_interno_do_sigaa_ao_abrir_turma_informa_causa():
    erro = (
        '<div id="painel-erro"><div id="mensagem-erro">'
        "<h3>Comportamento Inesperado!</h3></div></div>"
    )
    session = SharedSession(erro, history=HISTORY_FORM)

    with pytest.raises(ClassroomUnavailable, match="Comportamento Inesperado"):
        await Classrooms(session).list_classroom_members("AAA")  # type: ignore[arg-type]
