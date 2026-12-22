"""Recap mensal: quando abre, que mês mostra e quais cartas, definidos no painel.

Os números são calculados no aparelho de cada pessoa; aqui só fica a configuração.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

KEY = "recap_config"


Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Month = Annotated[str, Field(pattern=r"^(auto|\d{4}-(0[1-9]|1[0-2]))$")]


class RecapPeriod(BaseModel):
    """Uma abertura marcada: do primeiro ao último dia, com o mês que ela resume."""

    model_config = ConfigDict(extra="forbid")

    opens: Day
    closes: Day
    # `auto`: o mês da abertura (ou o anterior, se abrir antes do dia 15)
    month: Month = "auto"

    @model_validator(mode="after")
    def _order(self):
        if date.fromisoformat(self.closes) < date.fromisoformat(self.opens):
            raise ValueError("O fechamento não pode ser anterior à abertura.")
        return self


class RecapConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # todo mês a partir de um dia; em datas marcadas; ou sempre aberto (teste)
    mode: Literal["monthly", "dates", "always"] = "monthly"
    start_day: int = Field(default=25, ge=1, le=28)
    duration_days: int = Field(default=10, ge=1, le=31)
    periods: list[RecapPeriod] = Field(default_factory=list, max_length=24)
    # nos modos todo mês e sempre aberto: fixa o mês resumido
    month: Month = "auto"
    skip_months: list[Annotated[int, Field(ge=1, le=12)]] = Field(
        default_factory=list, max_length=12
    )
    home_card: bool = True
    card_hours: bool = True
    card_subjects: bool = True
    card_rhythm: bool = True
    card_attendance: bool = True
    card_summary: bool = True
    allow_share: bool = True
    subjects_limit: int = Field(default=5, ge=3, le=8)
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
        return self


async def read_recap(session: AsyncSession) -> RecapConfig:
    row = await session.get(SystemText, KEY)
    if row is None:
        return RecapConfig()
    try:
        return RecapConfig.model_validate_json(row.value)
    except ValidationError:
        return RecapConfig()


async def save_recap(session: AsyncSession, config: RecapConfig) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))
