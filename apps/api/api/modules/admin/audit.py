"""Consulta paginada do registro imutável, sem decifrar nem pesquisar conteúdo de estudantes."""

import json
from datetime import date, datetime, time, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, JsonValue, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.main import DatabaseDep
from api.db.models import AdminLog
from api.inline import inline
from api.modules.admin.models import AdminAccount
from api.modules.admin.permissions import Role

# O painel mostra a hora local, então o dia escolhido no filtro também é o de Brasília.
BRASILIA = ZoneInfo("America/Sao_Paulo")
# Fora destes anos não há registro, e somar um dia ao último ano possível estoura.
Day = Annotated[date, Field(ge=date(2020, 1, 1), le=date(2100, 1, 1))]


class AuditQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # um pedaço do código ou vários códigos separados por vírgula
    action: str = Field(default="", max_length=6000)
    actor: str = Field(default="", max_length=64)
    role: Role | None = None
    target: str = Field(default="", max_length=32)
    since: Day | None = None
    until: Day | None = None
    order: Literal["newest", "oldest"] = "newest"
    page: int = Field(default=1, ge=1, le=100_000)
    page_size: int = Field(default=20, ge=10, le=100)

    @model_validator(mode="after")
    def dates(self):
        if self.since and self.until and self.since > self.until:
            raise ValueError("O início deve ser anterior ao fim.")
        return self


class Change(BaseModel):
    path: list[str]
    before: JsonValue
    after: JsonValue


class LogEntry(BaseModel):
    action: str
    target_type: str | None
    target_id: str | None
    detail: str | None
    created_at: datetime
    actor: str | None = None
    actor_role: str | None = None
    # só nas ações que guardam a configuração inteira, comparada com a gravação anterior
    changes: list[Change] | None = None


class LogPage(BaseModel):
    items: list[LogEntry]
    total: int
    page: int
    page_size: int


def _saved_settings(detail: str | None) -> dict | None:
    if not detail or not detail.startswith("{"):
        return None
    try:
        value = json.loads(detail)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


def compare(before: dict, after: dict, path: tuple[str, ...] = ()) -> list[Change]:
    changes = []
    for key in dict.fromkeys([*after, *before]):
        old, new = before.get(key), after.get(key)
        if old == new:
            continue
        if isinstance(old, dict) and isinstance(new, dict):
            changes += compare(old, new, (*path, key))
        else:
            changes.append(Change(path=[*path, key], before=old, after=new))
    return changes


async def _previous_details(
    session: AsyncSession, rows: list[AdminLog]
) -> dict[object, str | None]:
    """O que a mesma ação tinha gravado, no mesmo alvo, antes de cada registro."""
    if not rows:
        return {}
    history = (
        select(
            AdminLog.id,
            func.lag(AdminLog.detail, type_=AdminLog.detail.type)
            .over(
                partition_by=(
                    AdminLog.action,
                    AdminLog.target_type,
                    AdminLog.target_id,
                ),
                order_by=(AdminLog.created_at, AdminLog.id),
            )
            .label("previous"),
        )
        .where(
            AdminLog.action.in_({row.action for row in rows}),
            AdminLog.created_at <= max(row.created_at for row in rows),
        )
        .subquery()
    )
    found = await session.execute(
        select(history).where(history.c.id.in_([row.id for row in rows]))
    )
    return {row_id: previous for row_id, previous in found}


class AuditService:
    def __init__(self, db: DatabaseDep) -> None:
        self.db = db

    async def list(self, filters: AuditQuery) -> LogPage:
        async def read(session):
            query = select(AdminLog, AdminAccount.username).outerjoin(
                AdminAccount, AdminAccount.id == AdminLog.actor_id
            )
            action = filters.action.strip()
            if "," in action:
                query = query.where(AdminLog.action.in_(action.split(",")))
            elif action:
                query = query.where(AdminLog.action.icontains(action, autoescape=True))
            if filters.actor:
                query = query.where(
                    AdminAccount.username.icontains(
                        filters.actor.strip(), autoescape=True
                    )
                )
            if filters.target:
                query = query.where(AdminLog.target_type == filters.target)
            if filters.role:
                query = query.where(AdminLog.actor_role == filters.role)
            if filters.since:
                query = query.where(
                    AdminLog.created_at
                    >= datetime.combine(filters.since, time.min, BRASILIA)
                )
            if filters.until:
                query = query.where(
                    AdminLog.created_at
                    < datetime.combine(
                        filters.until + timedelta(days=1), time.min, BRASILIA
                    )
                )
            total = await session.scalar(
                select(func.count()).select_from(query.subquery())
            )
            order = (AdminLog.created_at, AdminLog.id)
            if filters.order == "newest":
                order = tuple(column.desc() for column in order)
            rows = (
                await session.execute(
                    query.order_by(*order)
                    .offset((filters.page - 1) * filters.page_size)
                    .limit(filters.page_size)
                )
            ).all()
            settings = {row.id: _saved_settings(row.detail) for row, _ in rows}
            previous = {
                row_id: _saved_settings(detail)
                for row_id, detail in (
                    await _previous_details(
                        session, [row for row, _ in rows if settings[row.id]]
                    )
                ).items()
            }
            return LogPage(
                items=[
                    LogEntry(
                        action=row.action,
                        target_type=row.target_type,
                        target_id=row.target_id,
                        detail=row.detail,
                        created_at=row.created_at,
                        actor=name,
                        actor_role=row.actor_role,
                        changes=compare(before, after)
                        if (after := settings[row.id])
                        and (before := previous.get(row.id))
                        else None,
                    )
                    for row, name in rows
                ],
                total=total or 0,
                page=filters.page,
                page_size=filters.page_size,
            )

        return await self.db.read(read)


AuditServiceDep = Annotated[AuditService, inline(AuditService)]
