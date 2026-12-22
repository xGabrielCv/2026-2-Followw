"""Recap mensal: quando abre, que mês mostra e quais cartas, definidos no painel.

Os números são calculados no aparelho de cada pessoa; aqui só fica a configuração.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

KEY = "recap_config"


class RecapConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # todo mês a partir de um dia; entre duas datas; ou sempre aberto (teste)
    mode: Literal["monthly", "dates", "always"] = "monthly"
    start_day: int = Field(default=25, ge=1, le=28)
    duration_days: int = Field(default=10, ge=1, le=31)
    opens: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    closes: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    # `auto`: o mês da abertura (ou o anterior, se abrir antes do dia 15)
    month: str = Field(default="auto", pattern=r"^(auto|\d{4}-(0[1-9]|1[0-2]))$")
    skip_months: list[Annotated[int, Field(ge=1, le=12)]] = Field(
        default_factory=list, max_length=12
    )
    home_card: bool = True
    card_summary: bool = True
    card_rhythm: bool = True
    card_attendance: bool = True
    card_subjects: bool = True
    # aulas com chamada lançada no mês para a presença aparecer
    min_lessons: int = Field(default=8, ge=1, le=60)
    title: str = Field(default="", max_length=60)
    message: str = Field(default="", max_length=140)

    @model_validator(mode="after")
    def _window(self):
        opens, closes = (
            date.fromisoformat(value) if value else None
            for value in (self.opens, self.closes)
        )
        if self.mode == "dates":
            if opens is None or closes is None:
                raise ValueError("Informe a abertura e o fechamento.")
            if closes < opens:
                raise ValueError("O fechamento não pode ser anterior à abertura.")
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
