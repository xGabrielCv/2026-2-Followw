"""O que o painel configura e quando o monitor está aberto."""

from datetime import datetime

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.core.config import settings as runtime
from api.db.models import SystemText

KEY = "seat_monitor"


class MonitorSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    registrations_open: bool = True
    collection_paused: bool = False
    sending_paused: bool = False
    semester: str = Field(default="", pattern=r"^$|^[0-9]{4}\.[0-9]$")
    # Janela da matrícula extraordinária. Fora dela o monitor fecha e apaga tudo.
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    interval_minutes: int = Field(default=5, ge=1, le=60)
    max_targets: int = Field(default=10, ge=1, le=30)
    silence_minutes: int = Field(default=15, ge=0, le=240)
    closed_message: str = Field(
        default="Novos cadastros estão fechados no momento.", max_length=240
    )
    # Ignora a janela e usa vagas simuladas, sem consultar o SIGAA. Nunca em produção.
    test_mode: bool = False

    def testing(self) -> bool:
        return self.test_mode and runtime.environment != "production"

    def is_open(self, now: datetime) -> bool:
        if self.testing():
            return True
        return bool(
            self.semester
            and self.starts_at
            and self.ends_at
            and self.starts_at <= now < self.ends_at
        )

    def period(self, now: datetime) -> str | None:
        """Identifica a matrícula em curso; alerta de outro período é apagado."""
        if not self.is_open(now):
            return None
        if self.testing():
            return "teste"
        assert self.starts_at is not None
        return f"{self.semester}|{self.starts_at.date().isoformat()}"


async def load(session: AsyncSession) -> MonitorSettings:
    row = await session.get(SystemText, KEY)
    if row is None:
        return MonitorSettings()
    try:
        return MonitorSettings.model_validate_json(row.value)
    except ValidationError:
        return MonitorSettings()


async def save(session: AsyncSession, value: MonitorSettings) -> None:
    row = await session.get(SystemText, KEY)
    if row is None:
        session.add(SystemText(key=KEY, value=value.model_dump_json()))
    else:
        row.value = value.model_dump_json()
