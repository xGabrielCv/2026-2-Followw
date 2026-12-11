"""Orçamento exclusivo dos PNG cifrados, sem carregar os arquivos na memória."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.context import apply_context, use_context


async def lock_photos(session: AsyncSession):
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtext('followw.lost_photos'))")
    )


async def usage(session: AsyncSession) -> dict[str, int]:
    row = (
        await session.execute(
            text(
                "SELECT count(*), coalesce(sum(octet_length(content)),0) FROM lost_photos"
            )
        )
    ).one()
    return {"photos": row[0], "used_bytes": row[1]}


async def trim(
    session: AsyncSession, *, budget: int | None = None, oldest: int = 0
) -> int:
    # Em um mesmo aviso, mantém as posições iniciais contíguas.
    if budget is not None and (await usage(session))["used_bytes"] <= budget:
        return 0
    if budget is None and oldest <= 0:
        return 0
    with use_context(scope="lost_photo_rotation"):
        await apply_context(session)
        removed = await session.scalar(
            text("""
            WITH ordered AS (
                SELECT item_id, position,
                sum(octet_length(content)) OVER (ORDER BY i.created_at DESC, item_id DESC, position ASC) AS running,
                row_number() OVER (ORDER BY i.created_at, item_id, position DESC) AS age
                FROM lost_photos JOIN lost_items i ON i.id=item_id
            ), removed AS (
                DELETE FROM lost_photos p USING ordered o
                WHERE p.item_id=o.item_id AND p.position=o.position
                AND (o.running > :budget OR o.age <= :oldest)
                RETURNING 1
            ) SELECT count(*) FROM removed
        """),
            {"budget": budget, "oldest": oldest},
        )
    await apply_context(session)
    return int(removed or 0)
