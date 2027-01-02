"""Avisos de atualização: o app avisa quando sai oferta, calendário, grupo, material ou estágio novo.

O servidor só diz **o que mudou de público** (semestre da oferta, grupos e materiais recentes por matéria).
Quem decide se interessa à pessoa é o próprio aparelho, que conhece as turmas dela: nada disso
identifica estudante. O painel liga, desliga e põe em modo de teste cada aviso e cada lembrete.
"""

from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import Classroom, ClassroomGroup, Material, SystemText, Tutorial
from api.db.texts import read_text

KEY = "update_popups"
LIMIT = 150

# off: nunca aparece; on: aparece quando há novidade; test: aparece em toda abertura (para testar).
Mode = Literal["off", "on", "test"]


PopupId = Literal["whatsnew", "alert", "share", "event", "reminder"]
# o convite de avaliação do semestre já inclui o compartilhamento, por isso vai antes dos avisos e lembretes
PRIORITY: tuple[PopupId, ...] = ("whatsnew", "alert", "share", "event", "reminder")


class EventRule(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    mode: Mode = "on"
    # texto próprio; vazio usa o texto padrão do app
    title: str = Field(default="", max_length=120)
    message: str = Field(default="", max_length=400)


class ReminderRule(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    mode: Mode = "on"
    title: str = Field(default="", max_length=120)
    message: str = Field(default="", max_length=400)
    # chance de aparecer, em %, quando o aluno abre o app e o intervalo já passou
    chance: int = Field(default=8, ge=0, le=100)


class IntegralizationNoticeConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    enabled: bool = True
    title: str = Field(default="", max_length=120)
    introduction: str = Field(default="", max_length=300)
    semester_end_title: str = Field(default="", max_length=160)
    semester_end_message: str = Field(default="", max_length=600)
    rounding_message: str = Field(default="", max_length=400)
    curriculum_message: str = Field(default="", max_length=400)


class UpdatePopupsConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    offer: EventRule = Field(default_factory=EventRule)
    calendar: EventRule = Field(default_factory=EventRule)
    group: EventRule = Field(default_factory=EventRule)
    material: EventRule = Field(default_factory=EventRule)
    internship: EventRule = Field(default_factory=EventRule)
    guide: EventRule = Field(default_factory=EventRule)
    remind_review: ReminderRule = Field(default_factory=ReminderRule)
    remind_group: ReminderRule = Field(default_factory=ReminderRule)
    remind_material: ReminderRule = Field(default_factory=ReminderRule)
    remind_backup: ReminderRule = Field(default_factory=ReminderRule)
    remind_share: ReminderRule = Field(default_factory=lambda: ReminderRule(chance=40))
    integralization_notice: IntegralizationNoticeConfig = Field(
        default_factory=IntegralizationNoticeConfig
    )
    # tempo mínimo entre dois lembretes aleatórios para a mesma pessoa
    reminder_interval_days: int = Field(default=7, ge=1, le=90)
    # por quantos dias um grupo ou material ainda conta como novidade
    novelty_days: int = Field(default=21, ge=3, le=21)
    # quem abre primeiro quando mais de um pop-up quer aparecer
    priority: list[PopupId] = Field(default_factory=lambda: list(PRIORITY))

    @field_validator("priority")
    @classmethod
    def _complete_priority(cls, value: list[PopupId]) -> list[PopupId]:
        ordered = list(dict.fromkeys(value))
        return ordered + [item for item in PRIORITY if item not in ordered]


class UpdateItem(BaseModel):
    subject: str
    semester: str
    at: datetime


class PublicUpdates(BaseModel):
    offer: str | None = Field(description="Semestre mais novo com turmas ofertadas.")
    groups: list[UpdateItem]
    materials: list[UpdateItem]
    guide: datetime | None = Field(
        default=None, description="Quando saiu o guia aprovado mais recente."
    )


async def read_config(session: AsyncSession) -> UpdatePopupsConfig:
    raw = await read_text(session, KEY)
    if raw is None:
        return UpdatePopupsConfig()
    try:
        return UpdatePopupsConfig.model_validate_json(raw)
    except ValidationError:
        return UpdatePopupsConfig()


async def save_config(
    session: AsyncSession, value: UpdatePopupsConfig
) -> UpdatePopupsConfig:
    row = await session.get(SystemText, KEY)
    if row is None:
        session.add(SystemText(key=KEY, value=value.model_dump_json()))
    else:
        row.value = value.model_dump_json()
    return value


async def read_updates(session: AsyncSession) -> PublicUpdates:
    config = await read_config(session)
    since = datetime.now(UTC) - timedelta(days=config.novelty_days)
    offer = await session.scalar(
        select(func.max(Classroom.semester)).where(Classroom.offer_active.is_(True))
    )
    groups = await session.execute(
        select(Classroom.subject_code, Classroom.semester, ClassroomGroup.created_at)
        .join(Classroom, Classroom.id == ClassroomGroup.classroom_id)
        .where(ClassroomGroup.created_at >= since)
        .order_by(ClassroomGroup.created_at.desc())
        .limit(LIMIT)
    )
    materials = await session.execute(
        select(Material.subject_code, Material.semester, Material.created_at)
        .where(Material.created_at >= since)
        .order_by(Material.created_at.desc())
        .limit(LIMIT)
    )
    guide = await session.scalar(
        select(func.max(Tutorial.approved_at)).where(Tutorial.status == "approved")
    )
    return PublicUpdates(
        offer=offer,
        guide=guide,
        groups=[UpdateItem(subject=s, semester=m, at=a) for s, m, a in groups],
        materials=[UpdateItem(subject=s, semester=m, at=a) for s, m, a in materials],
    )
