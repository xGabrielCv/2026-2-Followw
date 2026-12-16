"""Monitor de vagas. Nada aqui identifica aluno ou aparelho: não há IP, conta nem endereço de push.

`ticket` é o endereço de aviso lacrado no navegador com a chave do carteiro; o Followw não o abre.
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from api.db.base import Base, UUIDPrimaryKeyMixin


class SeatAlert(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "seat_alerts"

    # HMAC do código que só o navegador tem.
    verifier: Mapped[str] = mapped_column(unique=True)
    ticket: Mapped[str] = mapped_column(Text)
    period: Mapped[str] = mapped_column(index=True)
    paused: Mapped[bool] = mapped_column(default=False)
    tests: Mapped[int] = mapped_column(default=0)


class SeatTarget(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "seat_targets"
    __table_args__ = (
        UniqueConstraint("alert_id", "subject_code", "number", name="uq_seat_target"),
    )

    alert_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("seat_alerts.id", ondelete="CASCADE"), index=True
    )
    subject_code: Mapped[str] = mapped_column(index=True)
    # Vazio: qualquer turma da disciplina.
    number: Mapped[str] = mapped_column()
    enabled: Mapped[bool] = mapped_column(default=True)


class SeatState(Base):
    __tablename__ = "seat_states"

    subject_code: Mapped[str] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(primary_key=True)
    semester: Mapped[str] = mapped_column(primary_key=True)
    vacancies: Mapped[int] = mapped_column()
    occupied: Mapped[int] = mapped_column()
    open: Mapped[bool] = mapped_column()
    cycle: Mapped[int] = mapped_column(default=0)
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SeatNotice(Base):
    """Um aviso por alerta, turma e abertura."""

    __tablename__ = "seat_notices"

    alert_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("seat_alerts.id", ondelete="CASCADE"), primary_key=True
    )
    subject_code: Mapped[str] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(primary_key=True)
    cycle: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(default="pending")
    attempts: Mapped[int] = mapped_column(default=0)


class SeatStatus(Base):
    """Linha única: concessão do coletor e números agregados do último ciclo."""

    __tablename__ = "seat_status"

    id: Mapped[int] = mapped_column(primary_key=True)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_started: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_finished: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    units: Mapped[int] = mapped_column(default=0)
    failures: Mapped[int] = mapped_column(default=0)
    opened: Mapped[int] = mapped_column(default=0)
    sent: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None] = mapped_column()
    # Só no modo de teste: turmas com vagas forjadas, `"CODIGO|02": [vagas, ocupadas]`.
    simulated: Mapped[dict] = mapped_column(JSONB, default=dict)
