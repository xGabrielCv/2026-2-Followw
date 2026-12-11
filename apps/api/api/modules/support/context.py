"""Resumo público consultado sob demanda, sem cópia do item no chamado."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.academic_calendar import today
from api.db.models import (
    Classroom,
    ClassroomGroup,
    ForumPost,
    ForumReply,
    LostItem,
    Material,
    ProfessorReview,
    Tutorial,
)
from api.flags import menu
from api.modules.lost_items.router import Details
from api.modules.materials.service import oldest_semester


async def public_label(
    session: AsyncSession, kind: str | None, identifier: UUID | None
) -> str | None:
    if not identifier or not kind:
        return None
    visible = await menu(session)
    if kind == "post" and visible["comunidade"]:
        return await session.scalar(
            select(ForumPost.title).where(ForumPost.id == identifier)
        )
    if kind == "reply" and visible["comunidade"]:
        return await session.scalar(
            select(ForumPost.title)
            .join(ForumReply, ForumReply.post_id == ForumPost.id)
            .where(ForumReply.id == identifier)
        )
    if kind == "tutorial" and visible["guias"]:
        return await session.scalar(
            select(Tutorial.title).where(
                Tutorial.id == identifier, Tutorial.status == "approved"
            )
        )
    if kind == "group" and visible["grupos"]:
        group = (
            await session.execute(
                select(Classroom.subject_code, Classroom.number, Classroom.semester)
                .join(ClassroomGroup, ClassroomGroup.classroom_id == Classroom.id)
                .where(
                    ClassroomGroup.id == identifier, Classroom.offer_active.is_(True)
                )
            )
        ).one_or_none()
        if group:
            return f"{group.subject_code} · Turma {group.number} · {group.semester}"
    if kind == "review" and visible["avaliacoes"]:
        review = (
            await session.execute(
                select(ProfessorReview.subject_code, ProfessorReview.semester).where(
                    ProfessorReview.id == identifier
                )
            )
        ).one_or_none()
        if review:
            return " · ".join(x for x in review if x) or None
    if kind == "material" and visible["materiais"]:
        material = (
            await session.execute(
                select(Material.subject_code, Material.title, Material.semester).where(
                    Material.id == identifier, Material.semester >= oldest_semester()
                )
            )
        ).one_or_none()
        if material:
            return f"{material.subject_code} · {material.title} · {material.semester}"
    if kind == "notice" and visible["achados"]:
        notice = (
            await session.execute(
                select(
                    LostItem.kind, LostItem.details, LostItem.day, LostItem.campus
                ).where(LostItem.id == identifier, LostItem.expires_on > today())
            )
        ).one_or_none()
        if notice:
            info = Details.model_validate_json(notice.details)
            status = "Perdido" if notice.kind == "lost" else "Encontrado"
            campus = info.other_campus or {
                "darcy": "Darcy Ribeiro",
                "ceilandia": "Ceilândia",
            }.get(notice.campus, notice.campus.capitalize())
            return f"{status} · {info.other_item or info.item} · {info.other_color or info.color} · {campus} · {info.other_place or info.place} · {notice.day:%d/%m/%Y}"
    return None
