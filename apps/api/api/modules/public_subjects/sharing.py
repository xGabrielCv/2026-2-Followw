from collections.abc import Iterable, Mapping

from sigaa_client import StatisticsShare, StudentSituation
from sqlalchemy import ColumnElement, and_, cast, func, not_, select
from sqlalchemy.dialects.postgresql import JSONPATH

from api.db.models import Classroom, SharedStatistics

_ENROLLED = StudentSituation.MATRICULADO.value


def has_enrolled(shares: Iterable[StatisticsShare | Mapping[str, object]]) -> bool:
    """O docente ainda não consolidou a turma: parte dela segue como "matriculado"."""
    for share in shares:
        item = share.model_dump() if isinstance(share, StatisticsShare) else share
        if (
            item.get("situation") == _ENROLLED
            and float(str(item.get("percentage") or 0)) > 0
        ):
            return True
    return False


def closed_statistics() -> ColumnElement[bool]:
    """Turma com o resultado de todos os alunos. O parcial contaria como 0% de aprovação."""
    return and_(
        # `None` vira o null do JSON na coluna: só valem listas com fatias
        func.jsonb_typeof(Classroom.statistics) == "array",
        Classroom.statistics != [],
        not_(
            func.jsonb_path_exists(
                Classroom.statistics,
                cast(
                    f'$[*] ? (@.situation == "{_ENROLLED}" && @.percentage > 0)',
                    JSONPATH,
                ),
            )
        ),
    )


def shared_statistics() -> ColumnElement[bool]:
    """Turma com estatística que algum aluno liberou nos índices públicos."""
    return Classroom.id.in_(select(SharedStatistics.classroom_id))
