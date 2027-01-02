"""Recap mensal: quando abre, que mês mostra e quais cartas, definidos no painel.

Os números são calculados no aparelho de cada pessoa; aqui só fica a configuração.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.db.texts import read_text

KEY = "recap_config"


Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Month = Annotated[str, Field(pattern=r"^(auto|\d{4}-(0[1-9]|1[0-2]))$")]


def _ordered(start: str, end: str, message: str) -> None:
    if date.fromisoformat(end) < date.fromisoformat(start):
        raise ValueError(message)


class RecapPeriod(BaseModel):
    """Uma abertura marcada: do primeiro ao último dia, com o mês que ela resume."""

    model_config = ConfigDict(extra="forbid")

    opens: Day
    closes: Day
    # `auto`: o mês da abertura (ou o anterior, se abrir antes do dia 15)
    month: Month = "auto"

    @model_validator(mode="after")
    def _order(self):
        _ordered(self.opens, self.closes, "O fechamento não pode vir antes.")
        return self


class RecapBlock(BaseModel):
    """Intervalo em que o recap nunca abre, como as férias."""

    model_config = ConfigDict(extra="forbid")

    starts: Day
    ends: Day

    @model_validator(mode="after")
    def _order(self):
        _ordered(self.starts, self.ends, "O fim do bloqueio não pode vir antes.")
        return self


class RecapSemesterEnd(BaseModel):
    """Data marcada para o recap do último mês de um semestre."""

    model_config = ConfigDict(extra="forbid")

    semester: str = Field(pattern=r"^\d{4}\.[1-4]$")
    opens: Day
    closes: Day

    @model_validator(mode="after")
    def _order(self):
        _ordered(self.opens, self.closes, "O fechamento não pode vir antes.")
        return self


class RecapConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # perto do fim de cada mês; em datas marcadas; ou sempre aberto (teste)
    mode: Literal["monthly", "dates", "always"] = "monthly"
    # últimos dias do mês em que já abre e dias do mês seguinte em que segue aberto
    days_before: int = Field(default=5, ge=1, le=15)
    days_after: int = Field(default=5, ge=0, le=15)
    periods: list[RecapPeriod] = Field(default_factory=list, max_length=24)
    blocked: list[RecapBlock] = Field(default_factory=list, max_length=24)
    # nos modos automático e sempre aberto: fixa o mês resumido
    month: Month = "auto"
    skip_months: list[Annotated[int, Field(ge=1, le=12)]] = Field(
        default_factory=list, max_length=12
    )
    # só abre em mês com aula; os cursos de verão contam apenas se pedidos
    follow_calendar: bool = True
    include_summer: bool = False
    # no último mês do semestre: fim do mês, fim das aulas ou data marcada
    semester_end: Literal["month", "after_classes", "date"] = "month"
    semester_ends: list[RecapSemesterEnd] = Field(default_factory=list, max_length=12)
    # meses anteriores que dá para rever no Perfil
    history: bool = True
    history_months: int = Field(default=12, ge=1, le=24)
    home_card: bool = True
    card_hours: bool = True
    card_subjects: bool = True
    card_rhythm: bool = True
    card_attendance: bool = True
    card_summary: bool = True
    allow_share: bool = True
    # 0 lista todas as matérias do mês
    subjects_limit: int = Field(default=0, ge=0, le=12)
    # com menos dias de aula que isto no mês, o recap não aparece
    min_days: int = Field(default=1, ge=1, le=20)
    # aulas com chamada lançada no mês para a presença aparecer
    min_lessons: int = Field(default=8, ge=1, le=60)
    title: str = Field(default="", max_length=60)
    message: str = Field(default="", max_length=140)

    @model_validator(mode="after")
    def _window(self):
        if self.mode == "dates" and not self.periods:
            raise ValueError("Cadastre ao menos um período.")
        if not any(
            (
                self.card_hours,
                self.card_subjects,
                self.card_rhythm,
                self.card_attendance,
                self.card_summary,
            )
        ):
            raise ValueError("Mantenha ao menos uma carta do recap ativada.")
        return self


async def read_recap(session: AsyncSession) -> RecapConfig:
    raw = await read_text(session, KEY)
    if raw is None:
        return RecapConfig()
    try:
        return RecapConfig.model_validate_json(raw)
    except ValidationError:
        return RecapConfig()


async def save_recap(session: AsyncSession, config: RecapConfig) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))
