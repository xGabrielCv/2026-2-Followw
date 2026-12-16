"""O que o painel configura, qual matrícula vale agora e quando o monitor está aberto."""

import re
from datetime import datetime, time, timedelta
from typing import NamedTuple
from zoneinfo import ZoneInfo

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
)
from sqlalchemy.ext.asyncio import AsyncSession

from api.academic_calendar import read_calendar
from api.core.config import settings as runtime
from api.db.models import SystemText

KEY = "seat_monitor"
EVENT_ID = "extraordinary_enrollment"
BRASILIA = ZoneInfo("America/Sao_Paulo")
PLACEHOLDERS = (
    "materia",
    "codigo",
    "turma",
    "vagas",
    "horario",
    "professor",
    "hora",
)
TITLE = "Abriu vaga: {materia}"
BODY = "Turma {turma} · {vagas}\n{horario}\n{professor}\nVisto às {hora}. Corra para o SIGAA."


class Window(NamedTuple):
    semester: str
    starts_at: datetime | None
    ends_at: datetime | None


class MonitorSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    registrations_open: bool = True
    collection_paused: bool = False
    sending_paused: bool = False
    # Automático: o semestre da próxima matrícula extraordinária do calendário.
    auto_semester: bool = True
    include_summer: bool = False
    semester: str = Field(default="", pattern=r"^$|^[0-9]{4}\.[0-9]$")
    # Automático: datas do calendário acadêmico. Manual: as digitadas aqui.
    auto_dates: bool = True
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    interval_minutes: int = Field(default=5, ge=1, le=60)
    workers: int = Field(default=2, ge=1, le=6)
    request_gap_ms: int = Field(default=1000, ge=200, le=5000)
    confirm_seconds: int = Field(default=8, ge=0, le=60)
    max_targets: int = Field(default=10, ge=1, le=30)
    max_boxes: int = Field(default=20000, ge=10, le=100000)
    silence_minutes: int = Field(default=15, ge=0, le=240)
    notice_ttl_minutes: int = Field(default=30, ge=5, le=240)
    max_attempts: int = Field(default=4, ge=1, le=8)
    notice_title: str = Field(default=TITLE, min_length=3, max_length=80)
    notice_body: str = Field(default=BODY, min_length=3, max_length=240)
    closed_message: str = Field(
        default="Novos cadastros estão fechados no momento.", max_length=240
    )
    # Abre fora do período e usa vagas simuladas, sem consultar o SIGAA. Nunca em produção.
    test_mode: bool = False

    @field_validator("notice_title", "notice_body")
    @classmethod
    def _known_placeholders(cls, value: str) -> str:
        unknown = set(re.findall(r"\{([^{}]*)\}", value)) - set(PLACEHOLDERS)
        if unknown:
            raise ValueError(f"Campo desconhecido no aviso: {', '.join(unknown)}")
        return value

    def testing(self) -> bool:
        return self.test_mode and runtime.environment != "production"


class Monitor(NamedTuple):
    """A configuração já resolvida para este momento."""

    settings: MonitorSettings
    window: Window
    now: datetime

    @property
    def open(self) -> bool:
        if self.settings.testing():
            return True
        start, end = self.window.starts_at, self.window.ends_at
        return bool(start and end and self.window.semester) and start <= self.now < end

    @property
    def period(self) -> str | None:
        """Identifica a matrícula em curso; cadastro de outro período é apagado."""
        if not self.open:
            return None
        if self.settings.testing():
            return f"teste|{self.window.semester}"
        return f"{self.window.semester}|{self.window.starts_at.date().isoformat()}"


def calendar_windows(calendar, include_summer: bool) -> list[Window]:
    """As matrículas extraordinárias publicadas no calendário, em ordem de início."""
    found = []
    for semester in calendar.list_semesters():
        if not include_summer and semester.semester[-1] not in "12":
            continue
        for item in semester.events:
            if item.id != EVENT_ID:
                continue
            start = datetime.combine(
                item.start_date, item.start_time or time.min, BRASILIA
            )
            end = (
                datetime.combine(item.end_date, item.end_time, BRASILIA)
                if item.end_time
                else datetime.combine(
                    item.end_date + timedelta(days=1), time.min, BRASILIA
                )
            )
            found.append(Window(semester.semester, start, end))
    return sorted(found, key=lambda window: window.starts_at)


def resolve(settings: MonitorSettings, calendar, now: datetime) -> Window:
    """Passada a matrícula de um semestre, o monitor olha sempre para a seguinte."""
    windows = calendar_windows(calendar, settings.include_summer)
    upcoming = [window for window in windows if window.ends_at > now]
    if settings.auto_semester or not settings.semester:
        chosen = upcoming[0] if upcoming else None
        semester = chosen.semester if chosen else settings.semester
    else:
        semester = settings.semester
        chosen = next(
            (
                window
                for window in calendar_windows(calendar, True)
                if window.semester == semester
            ),
            None,
        )
    if not settings.auto_dates:
        return Window(semester, settings.starts_at, settings.ends_at)
    if chosen is None:
        return Window(semester, None, None)
    return Window(semester, chosen.starts_at, chosen.ends_at)


async def load(session: AsyncSession) -> MonitorSettings:
    row = await session.get(SystemText, KEY)
    if row is None:
        return MonitorSettings()
    try:
        return MonitorSettings.model_validate_json(row.value)
    except ValidationError:
        return MonitorSettings()


async def current(session: AsyncSession, now: datetime) -> Monitor:
    settings = await load(session)
    calendar = await read_calendar(session)
    return Monitor(settings, resolve(settings, calendar, now), now)


async def save(session: AsyncSession, value: MonitorSettings) -> None:
    row = await session.get(SystemText, KEY)
    if row is None:
        session.add(SystemText(key=KEY, value=value.model_dump_json()))
    else:
        row.value = value.model_dump_json()
