import asyncio
import calendar
from datetime import date, timedelta

from sqlalchemy import delete, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from api.academic_calendar import today
from api.community_limits import CommunityLimits
from api.db.context import use_context
from api.db.main import Database, async_session
from api.db.models import LostItem
from api.logger import event


def months_after(start: date, months: int) -> date:
    years, index = divmod(start.month - 1 + months, 12)
    year, month = start.year + years, index + 1
    return date(year, month, min(start.day, calendar.monthrange(year, month)[1]))


def deadline(start: date, days: int, default_months: int) -> date:
    return start + timedelta(days=days) if days else months_after(start, default_months)


async def reschedule(session: AsyncSession, limits: CommunityLimits):
    # Só avisos ainda vigentes. Alterar o prazo não conta como atualização.
    await session.execute(
        text("""
        UPDATE lost_items SET
          archive_on=CASE WHEN status='open' THEN
            ((updated_at AT TIME ZONE 'America/Sao_Paulo')::date +
              coalesce(nullif(:archive,0)*interval '1 day', interval '3 months'))::date
            ELSE archive_on END,
          expires_on=((created_at AT TIME ZONE 'America/Sao_Paulo')::date +
              coalesce(nullif(:expiry,0)*interval '1 day',interval '6 months'))::date
        WHERE expires_on > :today
    """),
        {
            "archive": limits.lost_archive_days,
            "expiry": limits.lost_expiry_days,
            "today": today(),
        },
    )
    await session.execute(delete(LostItem).where(LostItem.expires_on <= today()))


async def purge(db: Database) -> None:
    async def expire(session):
        await session.execute(delete(LostItem).where(LostItem.expires_on <= today()))

    with use_context(scope="lost_cleanup"):
        await db.write(expire)


async def cleanup_loop() -> None:
    while True:
        try:
            await purge(Database(async_session))
        except (SQLAlchemyError, OSError, TimeoutError) as error:
            event("lost_items.cleanup_failed", error_type=type(error).__name__)
        await asyncio.sleep(3600)
