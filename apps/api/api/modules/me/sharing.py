"""Liberar os índices das turmas encerradas do aluno, sem ligar a turma a quem liberou."""

import asyncio
import secrets
import uuid
from datetime import UTC, datetime
from typing import Annotated

import httpx
from pydantic import BaseModel, Field, StringConstraints
from sigaa_client import SigaaError
from sqlalchemy import delete, func, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.account import Account
from api.anonymous import resource_key
from api.db.context import apply_context, set_context
from api.db.main import Database
from api.db.models import Classroom, SharedStatistics
from api.modules.classrooms.repository import ClassroomRepository
from api.modules.classrooms.service import ClassroomService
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
    missing = [
        turma.row.id for turma in eligible if turma.row.statistics_synced_at is None
    ]
    pending = False
    minted: dict[uuid.UUID, str] = {}
    if shared and missing:
        # Credenciais nunca saem para filas persistentes, nem mesmo cifradas.
        try:
            async with asyncio.timeout(15):
                minted.update(
                    await fetch_and_share_statistics(
                        account.connection,
                        db,
                        keys,
                        turmas=turmas,
                        include_closing=include_closing,
                        share=False,
                    )
                )
        except TimeoutError, SigaaError, httpx.HTTPError:
            pending = True
    # Com as chaves recém-sorteadas, para a mesma turma não ganhar uma segunda liberação. Ao desativar,
    # vale toda turma que o navegador tem chave, inclusive a do semestre em encerramento.
    known = {**keys, **minted}
    targets = eligible_ids if shared else list(keys)
    count, more = await db.write(
        lambda session: _share(session, known, targets, shared)
    )
    minted.update(more)
    return SharingStatus(
        shared=shared,
        classrooms=count if shared else 0,
        pending=pending,
        keys=minted if shared else {},
    )


async def fetch_and_share_statistics(
    connection: SigaaConnection,
    db: Database,
    keys: dict[uuid.UUID, str],
    *,
    turmas: list | None = None,
    include_closing: bool = False,
    share: bool = True,
) -> dict[uuid.UUID, str]:
    """Job: busca os índices das turmas encerradas (ou em encerramento >= 98%) que faltam e os libera."""
    if turmas is None:
        account = Account(connection)
        turmas = await ClassroomService(account, db).list_turmas("all")
    client = await connection.client()
    eligible_ids = []
    for turma in turmas:
        if turma.current and not include_closing:
            continue
        eligible_ids.append(turma.row.id)
        if turma.row.statistics_synced_at is not None:
            continue
        shares = await client.classrooms.get_classroom_statistics(turma.front_end_id)
        # Turma ainda em curso sem consolidação devolve lista vazia: não grava nem marca como sincronizada.
        if turma.current and not shares:
            continue
        await db.write(
            lambda session, turma=turma, shares=shares: ClassroomRepository(
                session
            ).save_statistics(turma.row.id, shares, datetime.now(UTC))
        )
    if not share:
        return {}
    _, minted = await db.write(
        lambda session: _share(session, keys, eligible_ids, shared=True)
    )
    return minted


async def _share(
    session: AsyncSession,
    keys_in: dict[uuid.UUID, str],
    classrooms: list,
    shared: bool,
) -> tuple[int, dict[uuid.UUID, str]]:
    """Grava (ou apaga) a liberação de cada turma com índice; devolve quantas."""
    if not classrooms:
        return 0, {}
    with_statistics = list(
        await session.scalars(
            select(Classroom.id).where(
                Classroom.id.in_(classrooms),
                func.jsonb_typeof(Classroom.statistics) == "array",
                Classroom.statistics != [],
            )
        )
    )
    if not with_statistics:
        return 0, {}
    minted: dict[uuid.UUID, str] = {}
    if shared:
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
    else:
        set_context(
            scope="statistics_share",
            share_keys=",".join(resource_key(key) for key in keys_in.values()),
        )
        await apply_context(session)
        # Só a liberação de quem tem a chave: outro aluno que liberou a mesma turma continua valendo.
        pairs = [
            (id_, resource_key(known))
            for id_ in classrooms
            if (known := keys_in.get(id_))
        ]
        if pairs:
            await session.execute(
                delete(SharedStatistics).where(
                    tuple_(
                        SharedStatistics.classroom_id, SharedStatistics.sharer_key
                    ).in_(pairs)
                )
            )
    return len(with_statistics), minted
