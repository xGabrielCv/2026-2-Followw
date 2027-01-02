"""Monitor de vagas. Nada aqui identifica aluno ou aparelho, nem junta as turmas de uma pessoa.

Cada turma acompanhada é uma "caixa postal" independente: verificador próprio, endereço de push
próprio (um por turma no navegador) e nenhuma coluna que ligue uma caixa a outra. `ticket` chega
lacrado com a chave do carteiro; o Followw não o abre. A lista que permite religar os avisos fica
num cofre cifrado no navegador, que o servidor não consegue ler.
"""

import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import DateTime, Index, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from api.db.base import Base, UUIDPrimaryKeyMixin


class SeatBox(Base, UUIDPrimaryKeyMixin):
    """Uma turma acompanhada por um navegador. Sem datas: nada para correlacionar."""

    __tablename__ = "seat_boxes"
    # Sem diário (WAL): o conteúdo não fica registrado em nenhuma história do banco, nem em réplicas.
    # Uma queda brusca esvazia a tabela; o navegador recadastra sozinho.
    __table_args__: ClassVar = {"prefixes": ["UNLOGGED"]}

    # HMAC de uma chave derivada no navegador para esta turma.
    verifier: Mapped[str] = mapped_column(unique=True)
    ticket: Mapped[str] = mapped_column(Text)
    period: Mapped[str] = mapped_column(index=True)
    subject_code: Mapped[str] = mapped_column(index=True)
    # Vazio: qualquer turma da disciplina.
    number: Mapped[str] = mapped_column()


class SeatVault(Base):
    """Lista de turmas cifrada no navegador, para religar com o código."""

    __tablename__ = "seat_vaults"
    __table_args__: ClassVar = (
        Index("ix_seat_vaults_period", "period"),
        {"prefixes": ["UNLOGGED"]},
    )

    verifier: Mapped[str] = mapped_column(primary_key=True)
    period: Mapped[str] = mapped_column()
    data: Mapped[str] = mapped_column(Text)


class SeatState(Base):
    __tablename__ = "seat_states"
    __table_args__ = (Index("ix_seat_states_semester_open", "semester", "open"),)

    subject_code: Mapped[str] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(primary_key=True)
    semester: Mapped[str] = mapped_column(primary_key=True)
    vacancies: Mapped[int] = mapped_column()
    occupied: Mapped[int] = mapped_column()
    open: Mapped[bool] = mapped_column()
    cycle: Mapped[int] = mapped_column(default=0)
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Somado por turma: quando saiu o último aviso e quantos, sem ligação com nenhuma caixa.
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notified: Mapped[int] = mapped_column(default=0)


class SeatNotice(Base):
    """Um aviso por caixa, turma e abertura."""

    __tablename__ = "seat_notices"
    __table_args__ = (
        Index(
            "ix_seat_notices_pending",
            "status",
            "created_at",
            postgresql_where=text("status = 'pending'"),
        ),
        Index("ix_seat_notices_subject", "subject_code", "number", "created_at"),
    )

    box_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    subject_code: Mapped[str] = mapped_column(primary_key=True)
    number: Mapped[str] = mapped_column(primary_key=True)
    cycle: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(default="pending")
    attempts: Mapped[int] = mapped_column(default=0)


class SeatStatus(Base):
    """Linha única: concessão do coletor e números somados do último ciclo."""

    __tablename__ = "seat_status"

    id: Mapped[int] = mapped_column(primary_key=True)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_started: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_finished: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    units: Mapped[int] = mapped_column(default=0)
    workers: Mapped[int] = mapped_column(default=0)
    duration_ms: Mapped[int] = mapped_column(default=0)
    classes: Mapped[int] = mapped_column(default=0)
    failures: Mapped[int] = mapped_column(default=0)
    opened: Mapped[int] = mapped_column(default=0)
    sent: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None] = mapped_column()
    # Só no modo de teste: turmas com vagas forjadas, `"CODIGO|02": [vagas, ocupadas]`.
    simulated: Mapped[dict] = mapped_column(JSONB, default=dict)
