"""Painel: horários, preços e dias do restaurante universitário."""

from fastapi import APIRouter, Request

from api.db.main import DatabaseDep
from api.modules.admin import auth
from api.modules.admin.service import log
from api.restaurant_config import RestaurantConfig, read_restaurant, save_restaurant

router = APIRouter()


@router.get("", dependencies=[auth.require_permission("operations")])
async def overview(db: DatabaseDep) -> RestaurantConfig:
    return await db.read(read_restaurant)


@router.get("/default", dependencies=[auth.require_permission("operations")])
async def default() -> RestaurantConfig:
    return RestaurantConfig()


@router.put("", dependencies=[auth.require_permission("configure")])
async def change(
    body: RestaurantConfig, request: Request, db: DatabaseDep
) -> RestaurantConfig:
    async def write(session):
        await save_restaurant(session, body)
        await log(
            session,
            "restaurant.change",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return body
