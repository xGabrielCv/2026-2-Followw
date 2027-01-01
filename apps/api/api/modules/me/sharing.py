"""Liberar os índices das turmas encerradas do aluno, sem ligar a turma a quem liberou."""

import asyncio
import secrets
import uuid
from datetime import UTC, datetime
from typing import Annotated

import httpx
from pydantic import BaseModel, Field, StringConstraints
from sigaa_client import (
    ClassroomUnavailable,
    LinkChoiceRequired,
    SigaaError,
    SigaaParseError,
)
from sqlalchemy import delete, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.account import Account
from api.anonymous import resource_key
from api.db.context import apply_context, set_context
from api.db.main import Database
from api.db.models import Classroom, SharedStatistics
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.classrooms.service import (
    ClassroomService,
    Turma,
    saved_statistics,
    statistics_outdated,
)
from api.modules.public_subjects.sharing import closed_statistics, has_enrolled
from api.sigaa import SigaaConnection


class SharingInput(BaseModel):
    shared: bool
    # Chaves que o navegador guardou de liberações anteriores (turma -> chave): servem para não contar
    # a mesma turma duas vezes e para desfazer só a sua liberação.
    keys: dict[
        uuid.UUID, Annotated[str, StringConstraints(min_length=32, max_length=64)]
    ] = Field(default_factory=dict, max_length=500)
    # Quando o semestre atinge >= 98%, verifica também turmas do semestre atual já consolidadas no SIGAA.
    include_closing: bool | None = None


class SharingStatus(BaseModel):
    shared: bool
    # Turmas do aluno com índice liberado agora.
    classrooms: int
    # Há turmas encerradas sem índice ainda: um job os busca e libera em seguida.
    pending: bool = False
    # Chaves NOVAS, sorteadas agora, uma por turma liberada: o navegador as guarda (o servidor só guarda
    # o verificador) e as manda de volta para desfazer. Nada liga uma turma à outra.
    keys: dict[uuid.UUID, str] = Field(default_factory=dict)


def _scope(classroom_id: object) -> str:
    return f"statistics:{classroom_id}"  # só para linhas legadas (migração)


async def set_sharing(
    account: Account,
    db: Database,
    shared: bool,
    keys: dict[uuid.UUID, str],
    *,
    include_closing: bool = False,
) -> SharingStatus:
    turmas = await ClassroomService(account, db).list_turmas("all")
    eligible = [turma for turma in turmas if not turma.current or include_closing]
    eligible_ids = [turma.row.id for turma in eligible]
    pending = False
    if shared:
        calendar = await db.read(academic_calendar.read_calendar)
        saved = await db.read(lambda session: saved_statistics(session, eligible_ids))
        missing = [
            turma
            for turma in eligible
            if statistics_outdated(
                saved.get(turma.row.id), turma.row.semester, calendar
            )
        ]
        # Credenciais nunca saem para filas persistentes, nem mesmo cifradas.
        try:
            async with asyncio.timeout(15):
                pending = not await _fetch_missing(account.connection, db, missing)
        except TimeoutError, SigaaError, httpx.HTTPError:
            pending = True
    # Ao desativar, vale toda turma que o navegador tem chave, inclusive a do semestre em
    # encerramento.
    targets = eligible_ids if shared else list(keys)
    count, minted = await db.write(
        lambda session: _share(session, keys, targets, shared)
    )
    return SharingStatus(
        shared=shared,
        classrooms=count if shared else 0,
        pending=pending,
        keys=minted if shared else {},
    )


async def _fetch_missing(
    connection: SigaaConnection, db: Database, turmas: list[Turma]
) -> bool:
    """Lê os índices que faltam, em sequência; `False` se alguma leitura precisa ser repetida."""
    if not turmas:
        return True
    client = await connection.client()
    complete = True
    for turma in turmas:
        try:
            shares = await client.classrooms.get_classroom_statistics(
                turma.front_end_id
            )
        except LinkChoiceRequired:
            raise
        except ClassroomUnavailable:
            # Turma que o SIGAA nunca abre: repetir a cada acesso não muda nada.
            continue
        except SigaaParseError:
            # A falha é desta turma; as outras seguem.
            complete = False
            continue
        # Turma em curso sem consolidação: não grava. O envio do semestre encerrado a busca.
        if turma.current and (not shares or has_enrolled(shares)):
            continue
        await db.write(
            lambda session, turma=turma, shares=shares: ClassroomRepository(
                session
            ).save_statistics(turma.row.id, shares, datetime.now(UTC))
        )
    return complete


async def _share(
    session: AsyncSession,
    keys_in: dict[uuid.UUID, str],
    classrooms: list,
    shared: bool,
) -> tuple[int, dict[uuid.UUID, str]]:
    """Grava a liberação de cada turma com índice (ou desfaz as suas); devolve quantas."""
    if not shared:
        await _withdraw(session, classrooms, keys_in)
        return 0, {}
    if not classrooms:
        return 0, {}
    with_statistics = list(
        await session.scalars(
            select(Classroom.id).where(
                Classroom.id.in_(classrooms), closed_statistics()
            )
        )
    )
    if not with_statistics:
        return 0, {}
    minted: dict[uuid.UUID, str] = {}
    existing = set(
        await session.scalars(
            select(SharedStatistics.sharer_key).where(
                SharedStatistics.classroom_id.in_(with_statistics)
            )
        )
    )
    rows = []
    for id_ in with_statistics:
        known = keys_in.get(id_)
        if known and resource_key(known) in existing:
            continue  # já liberada com esta chave: não conta duas vezes
        fresh = secrets.token_hex(32)
        minted[id_] = fresh
        rows.append({"classroom_id": id_, "sharer_key": resource_key(fresh)})
    if rows:
        set_context(
            scope="statistics_share",
            share_keys=",".join(row["sharer_key"] for row in rows),
        )
        await apply_context(session)
        await session.execute(
            insert(SharedStatistics).values(rows).on_conflict_do_nothing()
        )
    return len(with_statistics), minted


async def _withdraw(
    session: AsyncSession, classrooms: list, keys_in: dict[uuid.UUID, str]
) -> None:
    """Desfaz as liberações de quem tem a chave, qualquer que seja o índice da turma agora.

    Outro aluno que liberou a mesma turma continua valendo.
    """
    pairs = [
        (id_, resource_key(known)) for id_ in classrooms if (known := keys_in.get(id_))
    ]
    if not pairs:
        return
    set_context(scope="statistics_share", share_keys=",".join(key for _, key in pairs))
    await apply_context(session)
    await session.execute(
        delete(SharedStatistics).where(
            tuple_(SharedStatistics.classroom_id, SharedStatistics.sharer_key).in_(
                pairs
            )
        )
    )
