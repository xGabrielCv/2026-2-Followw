"""Restaurante universitário: horários, preços, dias de cada campus e fechamentos, no painel.

O cardápio vem do PDF do RU; isto é o que ele não diz. O padrão é o publicado pela UnB em
https://ru.unb.br/unidades/.
"""

from datetime import date
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.db.texts import read_text

KEY = "restaurant_config"

CampusKey = Literal["Darcy", "Gama", "Ceilandia", "Planaltina", "Fazenda"]
Meal = Literal["breakfast", "lunch", "dinner"]
MEALS: tuple[Meal, ...] = ("breakfast", "lunch", "dinner")
Clock = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Cents = Annotated[int, Field(ge=0, le=10_000)]
Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]


class MealTime(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: Clock
    end: Clock

    @model_validator(mode="after")
    def _order(self):
        if self.end <= self.start:
            raise ValueError("A refeição precisa terminar depois de começar.")
        return self


class MealTimes(BaseModel):
    model_config = ConfigDict(extra="forbid")

    breakfast: MealTime = MealTime(start="07:00", end="09:30")
    lunch: MealTime = MealTime(start="11:00", end="14:30")
    dinner: MealTime = MealTime(start="17:00", end="19:30")

    @model_validator(mode="after")
    def _sequence(self):
        if self.lunch.start < self.breakfast.end or self.dinner.start < self.lunch.end:
            raise ValueError(
                "Uma refeição não pode começar antes de a anterior acabar."
            )
        return self


class MealPrices(BaseModel):
    """Em centavos."""

    model_config = ConfigDict(extra="forbid")

    breakfast: Cents
    lunch: Cents
    dinner: Cents


class CampusDays(BaseModel):
    """As refeições de cada tipo de dia; vazio é fechado."""

    model_config = ConfigDict(extra="forbid")

    weekdays: list[Meal] = Field(default=list(MEALS), max_length=3)
    saturday: list[Meal] = Field(default=[], max_length=3)
    sunday: list[Meal] = Field(default=[], max_length=3)

    @field_validator("weekdays", "saturday", "sunday")
    @classmethod
    def _in_order(cls, value: list[Meal]) -> list[Meal]:
        return [meal for meal in MEALS if meal in value]


class Closure(BaseModel):
    """Um período sem atendimento, como o recesso."""

    model_config = ConfigDict(extra="forbid")

    campus: CampusKey | Literal["todos"] = "todos"
    starts: Day
    ends: Day
    message: str = Field(default="", max_length=140)

    @model_validator(mode="after")
    def _order(self):
        if date.fromisoformat(self.ends) < date.fromisoformat(self.starts):
            raise ValueError("O fim do fechamento não pode vir antes do começo.")
        return self


def _campuses() -> dict[CampusKey, CampusDays]:
    every_day = list(MEALS)
    return {
        "Darcy": CampusDays(saturday=every_day, sunday=every_day),
        "Gama": CampusDays(),
        "Ceilandia": CampusDays(saturday=["breakfast", "lunch"]),
        "Planaltina": CampusDays(saturday=every_day, sunday=every_day),
        "Fazenda": CampusDays(weekdays=["breakfast", "lunch"]),
    }


class RestaurantConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    times: MealTimes = MealTimes()
    # só os grupos com preço fixo conhecido; nos outros o app não avisa de saldo baixo
    group_2: MealPrices = MealPrices(breakfast=200, lunch=450, dinner=450)
    group_4: MealPrices = MealPrices(breakfast=150, lunch=250, dinner=250)
    # aviso de saldo menor que a próxima refeição, na conta do RU
    low_balance: bool = True
    campuses: dict[CampusKey, CampusDays] = _campuses()
    closures: list[Closure] = Field(default=[], max_length=20)

    @field_validator("campuses")
    @classmethod
    def _all_campuses(
        cls, value: dict[CampusKey, CampusDays]
    ) -> dict[CampusKey, CampusDays]:
        return {**_campuses(), **value}


async def read_restaurant(session: AsyncSession) -> RestaurantConfig:
    raw = await read_text(session, KEY)
    if raw is None:
        return RestaurantConfig()
    try:
        return RestaurantConfig.model_validate_json(raw)
    except ValidationError:
        return RestaurantConfig()


async def save_restaurant(session: AsyncSession, config: RestaurantConfig) -> None:
    await session.merge(SystemText(key=KEY, value=config.model_dump_json()))
