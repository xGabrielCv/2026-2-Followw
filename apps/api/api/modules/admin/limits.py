from datetime import UTC, datetime

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from api.community_limits import (
    KEY,
    CommunityLimits,
    forget_cached_limits,
    read_limits,
)
from api.db.main import DatabaseDep
from api.db.models import SystemText
from api.modules.admin import auth
from api.modules.admin.service import log
from api.modules.lost_items.retention import reschedule
from api.modules.lost_items.storage import lock_photos, trim, usage

router = APIRouter(dependencies=[auth.require_permission("configure")])


@router.get("")
async def get_limits(db: DatabaseDep) -> CommunityLimits:
    return await db.read(read_limits)


@router.put("")
async def set_limits(
    body: CommunityLimits, request: Request, db: DatabaseDep
) -> CommunityLimits:
    async def write(session: AsyncSession):
        await lock_photos(session)
        before = await read_limits(session)
        if (before.lost_archive_days, before.lost_expiry_days) != (
            body.lost_archive_days,
            body.lost_expiry_days,
        ):
            await reschedule(session, body)
        await trim(session, budget=body.lost_storage_gb * 1024**3)
        row = await session.get(SystemText, KEY)
        if row is None:
            session.add(SystemText(key=KEY, value=body.model_dump_json()))
        else:
            row.value = body.model_dump_json()
            row.updated_at = datetime.now(UTC)
        await log(
            session,
            "community.limits",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )
        return body

    result = await db.write(write)
    forget_cached_limits()
    return result


class PhotoCleanup(BaseModel):
    count: int = Field(ge=1, le=1000, strict=True)


@router.get("/notice-photos")
async def photo_usage(db: DatabaseDep):
    return await db.read(usage)


@router.post("/notice-photos/cleanup")
async def clean_oldest(body: PhotoCleanup, request: Request, db: DatabaseDep):
    async def write(session: AsyncSession):
        await lock_photos(session)
        removed = await trim(session, oldest=body.count)
        await log(
            session,
            "notice.photos.cleanup",
            detail=str(removed),
            actor=request.state.admin,
        )
        return {"removed": removed}

    return await db.write(write)
