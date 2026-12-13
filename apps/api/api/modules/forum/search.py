"""Busca no fórum sem decifrar tudo de novo a cada pedido.

Título e texto são cifrados no banco, então a comparação é feita na API. O texto já preparado para
a busca fica em memória (só neste processo) enquanto a publicação não muda. Publicação apagada não
reaparece: a lista de candidatas sempre vem do banco.
"""

import uuid
from datetime import datetime

from sigaa_client import lookup_key
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import ForumPost

_MAX_ENTRIES = 5000
_prepared: dict[uuid.UUID, tuple[datetime, str]] = {}


async def find(session: AsyncSession, candidates: Select, q: str) -> list[uuid.UUID]:
    """Ids de `candidates` (colunas `id` e `updated_at`) que têm todos os termos, na mesma ordem."""
    rows = (await session.execute(candidates)).all()
    missing = [
        row.id
        for row in rows
        if (cached := _prepared.get(row.id)) is None or cached[0] != row.updated_at
    ]
    if missing:
        fetched = (
            await session.execute(
                select(
                    ForumPost.id, ForumPost.updated_at, ForumPost.title, ForumPost.body
                ).where(ForumPost.id.in_(missing))
            )
        ).all()
        excess = len(_prepared) + len(fetched) - _MAX_ENTRIES
        if excess > 0:
            for key in list(_prepared)[:excess]:
                _prepared.pop(key, None)
        for post in fetched:
            text = f"{lookup_key(post.title)} {lookup_key(post.body)}"
            _prepared[post.id] = (post.updated_at, text)
    terms = lookup_key(q).split()
    return [
        row.id
        for row in rows
        if row.id in _prepared and all(term in _prepared[row.id][1] for term in terms)
    ]
