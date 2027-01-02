"""Fila de aprovação prévia: ver o envio inteiro e decidir se ele sobe para o aplicativo."""

import json
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import func, literal, select, text, union_all
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from api.community_limits import read_limits
from api.crypto import matches
from api.db.context import apply_context, set_context
from api.db.main import DatabaseDep
from api.db.models import (
    Classroom,
    Course,
    ForumPost,
    ForumReply,
    LostItem,
    Material,
    PendingSubmission,
    Professor,
    ProfessorReview,
    Subject,
    SystemText,
    Tutorial,
)
from api.modules.admin import app_names as names
from api.modules.admin import auth
from api.modules.admin.moderation import Decision, decide
from api.modules.admin.service import log
from api.modules.class_groups.service import GroupsInput, replace_groups
from api.modules.community.personal_data import (
    FORMATS,
    TYPES,
    PersonalDataRules,
)
from api.modules.community.review_queue import (
    KINDS,
    SETTINGS_KEY,
    Kind,
    ModerationSettings,
    discard,
    purge_expired_submissions,
    read_settings,
    review_time,
)
from api.modules.lost_items.router import Details, Notice, publish
from api.modules.lost_items.storage import lock_photos
from api.modules.professor_reviews.service import stored_fields
from api.storage import material_storage

router = APIRouter(dependencies=[auth.require_permission("moderate")])
# Mesma trava das decisões de denúncia: duas pessoas não decidem o mesmo item.
_LOCK = 865942119
_APPROVED = "Aprovado na fila de envios."
_REJECTED = "Recusado na fila de envios."


class Attachment(BaseModel):
    name: str
    mime: str
    size: int


class Submission(BaseModel):
    id: uuid.UUID
    kind: Kind
    kind_label: str
    action: str
    title: str
    detail: str | None
    fields: dict[str, str]
    created_at: datetime
    photos: int = 0
    file: Attachment | None = None


class SubmissionPage(BaseModel):
    items: list[Submission]
    total: int
    page: int
    page_size: int
    counts: dict[str, int]


def _fields(**values: object) -> dict[str, str]:
    return {key.replace("_", " "): str(value) for key, value in values.items() if value}


async def _view(session: AsyncSession, row: PendingSubmission) -> Submission:
    data = json.loads(row.payload)
    title, detail, fields, photos, file = "Envio", None, {}, 0, None
    match row.kind:
        case "forum_post":
            title, detail = data["title"], data["body"]
            course = (
                await session.get(Course, data["course_id"])
                if data.get("course_id")
                else None
            )
            fields = _fields(
                tipo=names.POST_KINDS.get(data["kind"], "Post"),
                campus=names.CAMPUSES.get(data.get("campus")),
                curso=course.name if course else None,
                matéria=data.get("subject"),
                assunto=names.TOPICS.get(data.get("topic")),
                semestre=data.get("semester"),
                dificuldade=data.get("difficulty"),
            )
        case "forum_reply":
            post = await session.get(ForumPost, uuid.UUID(row.target_id))
            title = f"Resposta em “{post.title}”" if post else "Resposta sem publicação"
            detail = data["body"]
        case "review":
            review = (
                await session.get(ProfessorReview, uuid.UUID(row.target_id))
                if row.action == "edit"
                else None
            )
            professor_id = review.professor_id if review else row.target_id
            professor = await session.get(Professor, professor_id)
            title = (
                f"Nota {data['rating']} · {professor.name if professor else 'docente'}"
            )
            # todo texto livre aparece: quem aprova precisa ler o que vai ao ar
            detail = "\n\n".join(
                f"{label}{written}"
                for label, key in (
                    ("", "comment"),
                    ("Dica: ", "tips"),
                    ("Como avalia: ", "assessment_notes"),
                )
                if (written := data.get(key))
            )
            criteria = data.get("criteria") or {}
            fields = _fields(
                matéria=data.get("subject"),
                semestre=data.get("semester"),
                chamada=names.ATTENDANCE.get(data.get("attendance")),
                cursaria_de_novo=names.RETAKE.get(data.get("would_retake")),
                modalidade=names.MODALITIES.get(data.get("modality")),
                avaliações=names.several(
                    names.ASSESSMENTS, data.get("assessment_types")
                ),
                marcas=names.several(names.TAGS, data.get("tags")),
                **{label: criteria.get(key) for key, label in names.CRITERIA.items()},
            )
        case "material":
            title = f"{row.target_id} · {data['title']}"
            fields = _fields(
                tipo=names.MATERIAL_KINDS.get(data.get("kind")),
                semestre=data.get("semester"),
                turma=data.get("classroom_number"),
                docentes=", ".join(data.get("professors") or []),
            )
            if row.action == "new":
                file = Attachment(
                    name=data["filename"], mime=data["mime"], size=row.size
                )
        case "lost_item":
            if row.action == "edit":
                title = "Novo local de entrega"
                detail = data.get("other_handoff")
            else:
                title = data.get("other_item") or data["item"]
                detail = data.get("description")
                fields = _fields(
                    situação="Perdido" if data["kind"] == "lost" else "Encontrado",
                    campus=data.get("other_campus") or names.CAMPUSES[data["campus"]],
                    cor=data.get("other_color") or data.get("color"),
                    local=data.get("other_place") or data.get("place"),
                    entrega=data.get("other_handoff")
                    or names.HANDOFFS.get(data.get("handoff")),
                    dia=data["day"],
                )
                photos = len(data["photos"])
        case "class_group":
            classroom = await session.get(Classroom, uuid.UUID(row.target_id))
            title = (
                f"Grupos de {classroom.subject_code} · turma {classroom.number} ({classroom.semester})"
                if classroom
                else "Grupos de uma turma que não existe mais"
            )
            detail = "\n".join(
                f"{group['platform']}: {group['url']}"
                + (f" (senha: {group['password']})" if group.get("password") else "")
                for group in data["groups"]
            )
    return Submission(
        id=row.id,
        kind=row.kind,
        kind_label=KINDS[row.kind],
        action=row.action,
        title=title,
        detail=detail,
        fields=fields,
        created_at=row.created_at,
        photos=photos,
        file=file,
    )


def _tutorial_view(row: Tutorial) -> Submission:
    return Submission(
        id=row.id,
        kind="tutorial",
        kind_label=KINDS["tutorial"],
        action="new",
        title=row.title,
        detail=f"{row.summary}\n\n{row.body}",
        fields=_fields(categoria=names.CATEGORIES.get(row.category, row.category)),
        created_at=row.created_at,
    )


def _searchable_payload(row: PendingSubmission) -> str:
    if row.kind != "lost_item":
        return row.payload
    data = json.loads(row.payload)
    data.pop("photos", None)
    return json.dumps(data, ensure_ascii=False)


async def _has_expired(session: AsyncSession) -> bool:
    days = (await read_settings(session)).expire_days
    if not days:
        return False
    cutoff = datetime.now(UTC) - timedelta(days=days)
    return (
        await session.scalar(
            select(PendingSubmission.id)
            .where(PendingSubmission.created_at < cutoff)
            .limit(1)
        )
        is not None
    )


@router.get("/approvals")
async def list_submissions(
    db: DatabaseDep,
    kind: Kind | None = None,
    q: Annotated[str, Query(max_length=120)] = "",
    order: Literal["newest", "oldest"] = "oldest",
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
) -> SubmissionPage:
    async def read(session: AsyncSession) -> SubmissionPage:
        counts = dict.fromkeys(KINDS, 0)
        for row_kind, total_kind in (
            await session.execute(
                select(
                    PendingSubmission.kind, func.count(PendingSubmission.id)
                ).group_by(PendingSubmission.kind)
            )
        ).all():
            if row_kind in counts:
                counts[row_kind] = int(total_kind)
        counts["tutorial"] = int(
            (
                await session.scalar(
                    select(func.count(Tutorial.id)).where(Tutorial.status == "pending")
                )
            )
            or 0
        )

        term = q.strip()
        desc_order = order == "newest"
        offset = (page - 1) * page_size
        if not term:
            total = counts[kind] if kind is not None else sum(counts.values())
            page_rows: list[PendingSubmission | Tutorial] = []
            if kind == "tutorial":
                order_cols = (
                    (Tutorial.created_at.desc(), Tutorial.id.desc())
                    if desc_order
                    else (Tutorial.created_at.asc(), Tutorial.id.asc())
                )
                page_rows = list(
                    await session.scalars(
                        select(Tutorial)
                        .where(Tutorial.status == "pending")
                        .order_by(*order_cols)
                        .offset(offset)
                        .limit(page_size)
                    )
                )
            elif kind is not None:
                order_cols = (
                    (PendingSubmission.created_at.desc(), PendingSubmission.id.desc())
                    if desc_order
                    else (
                        PendingSubmission.created_at.asc(),
                        PendingSubmission.id.asc(),
                    )
                )
                page_rows = list(
                    await session.scalars(
                        select(PendingSubmission)
                        .where(PendingSubmission.kind == kind)
                        .order_by(*order_cols)
                        .offset(offset)
                        .limit(page_size)
                    )
                )
            else:
                combined = union_all(
                    select(
                        PendingSubmission.id.label("id"),
                        PendingSubmission.created_at.label("created_at"),
                        literal("pending").label("source"),
                    ),
                    select(
                        Tutorial.id.label("id"),
                        Tutorial.created_at.label("created_at"),
                        literal("tutorial").label("source"),
                    ).where(Tutorial.status == "pending"),
                ).subquery()
                order_cols = (
                    (combined.c.created_at.desc(), combined.c.id.desc())
                    if desc_order
                    else (combined.c.created_at.asc(), combined.c.id.asc())
                )
                refs = (
                    await session.execute(
                        select(combined.c.id, combined.c.source)
                        .order_by(*order_cols)
                        .offset(offset)
                        .limit(page_size)
                    )
                ).all()
                pending_ids = [r.id for r in refs if r.source == "pending"]
                tutorial_ids = [r.id for r in refs if r.source == "tutorial"]
                by_pending = (
                    {
                        row.id: row
                        for row in await session.scalars(
                            select(PendingSubmission).where(
                                PendingSubmission.id.in_(pending_ids)
                            )
                        )
                    }
                    if pending_ids
                    else {}
                )
                by_tutorial = (
                    {
                        row.id: row
                        for row in await session.scalars(
                            select(Tutorial).where(Tutorial.id.in_(tutorial_ids))
                        )
                    }
                    if tutorial_ids
                    else {}
                )
                for ref in refs:
                    item = (
                        by_tutorial.get(ref.id)
                        if ref.source == "tutorial"
                        else by_pending.get(ref.id)
                    )
                    if item is not None:
                        page_rows.append(item)
            items = [
                _tutorial_view(row)
                if isinstance(row, Tutorial)
                else await _view(session, row)
                for row in page_rows
            ]
            return SubmissionPage(
                items=items,
                total=total,
                page=page,
                page_size=page_size,
                counts=counts,
            )

        search_window = 2000
        chosen: list[PendingSubmission | Tutorial] = []
        if kind != "tutorial":
            stmt = select(PendingSubmission)
            if kind is not None:
                stmt = stmt.where(PendingSubmission.kind == kind)
            chosen.extend(
                await session.scalars(
                    stmt.order_by(
                        PendingSubmission.created_at.desc(), PendingSubmission.id.desc()
                    ).limit(search_window)
                )
            )
        if kind in (None, "tutorial"):
            chosen.extend(
                await session.scalars(
                    select(Tutorial)
                    .where(Tutorial.status == "pending")
                    .order_by(Tutorial.created_at.desc(), Tutorial.id.desc())
                    .limit(search_window)
                )
            )
        chosen.sort(key=lambda row: (row.created_at, row.id), reverse=desc_order)
        # O conteúdo é cifrado no banco: a busca acontece depois de decifrar (ignorando fotos em base64).
        chosen = [
            row
            for row in chosen
            if matches(
                term,
                _searchable_payload(row)
                if isinstance(row, PendingSubmission)
                else f"{row.title} {row.summary} {row.body}",
            )
        ]
        items = [
            _tutorial_view(row)
            if isinstance(row, Tutorial)
            else await _view(session, row)
            for row in chosen[offset : offset + page_size]
        ]
        return SubmissionPage(
            items=items,
            total=len(chosen),
            page=page,
            page_size=page_size,
            counts=counts,
        )

    async def purge(session: AsyncSession) -> None:
        await purge_expired_submissions(session)

    if await db.read(_has_expired):
        await db.write(purge)
    return await db.read(read)


async def _row(session: AsyncSession, item_id: uuid.UUID) -> PendingSubmission:
    row = await session.get(PendingSubmission, item_id)
    if row is None:
        raise HTTPException(404, "Este envio já foi decidido; atualize a fila.")
    return row


@router.get("/approvals/{item_id}/file")
async def submission_file(item_id: uuid.UUID, db: DatabaseDep) -> Response:
    async def read(session: AsyncSession):
        row = await _row(session, item_id)
        if row.kind != "material" or row.action != "new":
            raise HTTPException(404, "Este envio não tem arquivo.")
        data = json.loads(row.payload)
        return row.storage_key, data["filename"], data["mime"]

    key, filename, mime = await db.read(read)
    content = await material_storage().read(key)
    if content is None:
        raise HTTPException(404, "Arquivo não encontrado no armazenamento.")
    return Response(
        content,
        media_type=mime,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
            "Cache-Control": "no-store",
        },
    )


@router.get("/approvals/{item_id}/photos/{position}")
async def submission_photo(
    item_id: uuid.UUID, position: int, db: DatabaseDep
) -> dict[str, str]:
    async def read(session: AsyncSession) -> str:
        data = json.loads((await _row(session, item_id)).payload)
        photos = data.get("photos") or []
        if not 1 <= position <= len(photos):
            raise HTTPException(404, "Foto não encontrada.")
        return photos[position - 1]

    return {"png": await db.read(read)}


def _gone() -> HTTPException:
    return HTTPException(
        409, "O conteúdo ligado a este envio não existe mais. Recuse o envio."
    )


async def _publish(session: AsyncSession, row: PendingSubmission) -> None:
    data = json.loads(row.payload)
    match row.kind:
        case "forum_post":
            session.add(
                ForumPost(
                    id=row.id,
                    kind=data["kind"],
                    title=data["title"],
                    body=data["body"],
                    campus=data.get("campus"),
                    course_id=data.get("course_id"),
                    subject_code=data.get("subject"),
                    topic=data.get("topic"),
                    difficulty=data.get("difficulty"),
                    semester=data.get("semester"),
                    author_key=row.owner_key,
                )
            )
        case "forum_reply":
            post_id = uuid.UUID(row.target_id)
            await session.execute(
                text("SELECT pg_advisory_xact_lock(:key)"),
                {"key": post_id.int % (2**63 - 1)},
            )
            post = await session.get(ForumPost, post_id)
            if post is None:
                raise _gone()
            limit = (await read_limits(session)).forum_replies
            if post.reply_count >= limit:
                raise HTTPException(409, "A conversa já chegou ao limite de respostas.")
            set_context(reply_limit=str(limit))
            await apply_context(session)
            session.add(
                ForumReply(
                    id=row.id,
                    post_id=post_id,
                    body=data["body"],
                    author_key=row.owner_key,
                    by_op=data["by_op"],
                )
            )
        case "review":
            values = stored_fields(data)
            if row.action == "edit":
                review = await session.get(ProfessorReview, uuid.UUID(row.target_id))
                if review is None:
                    raise _gone()
                await session.execute(
                    text("SELECT pg_advisory_xact_lock(hashtext(:scope))"),
                    {"scope": f"reviews:{review.professor_id}"},
                )
                for key, value in values.items():
                    setattr(review, key, value)
            else:
                await session.execute(
                    text("SELECT pg_advisory_xact_lock(hashtext(:scope))"),
                    {"scope": f"reviews:{row.target_id}"},
                )
                if await session.get(Professor, uuid.UUID(row.target_id)) is None:
                    raise _gone()
                session.add(
                    ProfessorReview(
                        id=row.id,
                        professor_id=uuid.UUID(row.target_id),
                        token_hash=row.owner_key,
                        **values,
                    )
                )
        case "material":
            values = {
                "title": data["title"],
                "kind": data["kind"],
                "semester": data["semester"],
                "classroom_number": data.get("classroom_number"),
                "professors": data.get("professors") or [],
            }
            if row.action == "edit":
                material = await session.get(Material, uuid.UUID(data["material_id"]))
                if material is None:
                    raise _gone()
                for key, value in values.items():
                    setattr(material, key, value)
            else:
                from api.modules.materials.service import (
                    oldest_semester,
                    total_cap,
                )

                await session.execute(
                    text("SELECT pg_advisory_xact_lock(hashtext('materials:global'))")
                )
                if await session.get(Subject, row.target_id) is None:
                    raise _gone()
                if await session.scalar(
                    select(func.count(Material.id)).where(
                        Material.subject_code == row.target_id,
                        Material.sha256 == data["sha256"],
                    )
                ):
                    raise HTTPException(409, "Esse arquivo já está na matéria.")
                oldest = oldest_semester()
                limits = await read_limits(session)
                subject_files, subject_bytes = (
                    await session.execute(
                        select(
                            func.count(Material.id),
                            func.coalesce(func.sum(Material.size), 0),
                        ).where(
                            Material.subject_code == row.target_id,
                            Material.semester >= oldest,
                        )
                    )
                ).one()
                if int(subject_files) + 1 > limits.materials_per_subject or (
                    int(subject_bytes) + row.size
                    > limits.materials_subject_mb * 1024 * 1024
                ):
                    raise HTTPException(
                        409, "O limite de arquivos desta matéria foi atingido."
                    )
                total_bytes = (
                    await session.scalar(
                        select(func.coalesce(func.sum(Material.size), 0)).where(
                            Material.semester >= oldest
                        )
                    )
                    or 0
                )
                if int(total_bytes) + row.size > total_cap(limits):
                    raise HTTPException(
                        409, "O limite global de arquivos do servidor foi atingido."
                    )
                session.add(
                    Material(
                        id=row.id,
                        subject_code=row.target_id,
                        filename=data["filename"],
                        mime=data["mime"],
                        size=row.size,
                        sha256=data["sha256"],
                        storage_key=row.storage_key,
                        uploader_key=row.owner_key,
                        **values,
                    )
                )
                await session.flush()
                from api.modules.materials.requests import fulfill

                await fulfill(session, data.get("request_id"), row.target_id, row.id)
        case "lost_item":
            await lock_photos(session)
            if row.action == "edit":
                item = await session.get(LostItem, uuid.UUID(row.target_id))
                if item is None:
                    raise _gone()
                details = Details.model_validate_json(item.details)
                details.handoff = data["handoff"]
                details.other_handoff = data["other_handoff"]
                item.details = details.model_dump_json()
            else:
                photos = data.pop("photos")
                data["day"] = date.fromisoformat(data["day"])
                await publish(
                    session,
                    row.id,
                    Notice.model_validate(data),
                    row.owner_key,
                    photos,
                )
        case "class_group":
            classroom = await session.get(Classroom, uuid.UUID(row.target_id))
            if classroom is None:
                raise _gone()
            await replace_groups(
                session, classroom.id, GroupsInput.model_validate(data)
            )


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["approve", "reject"]
    ids: list[uuid.UUID] = Field(min_length=1, max_length=50)
    reason: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)
        ]
        | None
    ) = None

    @field_validator("ids")
    @classmethod
    def unique(cls, value):
        return list(dict.fromkeys(value))


@router.post("/approvals")
async def decide_submissions(
    body: Choice, request: Request, db: DatabaseDep
) -> dict[str, int]:
    approve = body.action == "approve"
    reason = body.reason or (_APPROVED if approve else _REJECTED)

    async def write(session: AsyncSession) -> dict[str, int]:
        await session.execute(text(f"SELECT pg_advisory_xact_lock({_LOCK})"))
        for item_id in body.ids:
            row = await session.get(PendingSubmission, item_id)
            if row is None:
                tutorial = (
                    await session.scalars(
                        select(Tutorial).where(Tutorial.id == item_id).with_for_update()
                    )
                ).first()
                if tutorial is None or tutorial.status != "pending":
                    raise HTTPException(
                        409, "A fila mudou; atualize antes de decidir de novo."
                    )
                await decide(
                    session,
                    "tutorial",
                    item_id,
                    Decision(action="accept" if approve else "reject", reason=reason),
                    request.state.admin,
                )
                continue
            if approve:
                try:
                    await _publish(session, row)
                    await session.flush()
                except IntegrityError as error:
                    cause = getattr(error.orig, "__cause__", None)
                    if getattr(cause, "constraint_name", None) == "forum_reply_limit":
                        raise HTTPException(
                            409, "A conversa já chegou ao limite de respostas."
                        ) from None
                    raise
                row.storage_key = None  # o arquivo agora pertence ao material publicado
                await session.flush()
            await log(
                session,
                f"submission.{body.action}",
                row.kind,
                row.id,
                reason,
                actor=request.state.admin,
                content_proof=row.owner_key,
            )
            await discard(session, row)
        return {"processed": len(body.ids)}

    return await db.write(write)


class SettingsView(BaseModel):
    kinds: list[dict[str, object]]
    review_hours: int
    review_time: str
    max_pending_per_kind: int
    blocked_terms: list[str]
    hold_links: bool
    expire_days: int
    personal_data: PersonalDataRules
    personal_formats: list[dict[str, object]]


def _settings_view(settings: ModerationSettings) -> SettingsView:
    return SettingsView(
        kinds=[
            {"kind": kind, "label": label, "held": settings.requires_approval(kind)}
            for kind, label in KINDS.items()
        ],
        review_hours=settings.review_hours,
        review_time=review_time(settings.review_hours),
        max_pending_per_kind=settings.max_pending_per_kind,
        blocked_terms=settings.blocked_terms,
        hold_links=settings.hold_links,
        expire_days=settings.expire_days,
        personal_data=settings.personal_data,
        personal_formats=[
            {
                "code": code,
                "type": kind,
                "label": label,
                "example": example,
                "on": code == "phone_landline"
                and settings.personal_data.landline
                or code != "phone_landline"
                and settings.personal_data.formats.get(code, True),
                "in_file": code in settings.personal_data.file_formats,
            }
            for code, (kind, label, example) in FORMATS.items()
        ],
    )


@router.get("/approvals/settings")
async def get_settings(db: DatabaseDep) -> SettingsView:
    async def read(session: AsyncSession) -> SettingsView:
        return _settings_view(await read_settings(session))

    return await db.read(read)


@router.put("/approvals/settings", dependencies=[auth.require_permission("configure")])
async def put_settings(
    body: ModerationSettings, request: Request, db: DatabaseDep
) -> SettingsView:
    async def write(session: AsyncSession) -> SettingsView:
        nonlocal body
        if "spam" not in body.model_fields_set:
            # Esta tela não mostra o filtro de spam: o que está salvo continua valendo.
            body = body.model_copy(update={"spam": (await read_settings(session)).spam})
        value = body.model_dump_json()
        row = await session.get(SystemText, SETTINGS_KEY)
        if row is None:
            session.add(SystemText(key=SETTINGS_KEY, value=value))
        else:
            row.value = value
        await log(
            session,
            "moderation.settings",
            detail=_summary(body),
            actor=request.state.admin,
        )
        return _settings_view(body)

    return await db.write(write)


def _summary(body: ModerationSettings) -> str:
    """O que a auditoria mostra: toda opção da tela aparece, menos as palavras bloqueadas em si."""
    rules = body.personal_data
    types = {**TYPES, "landline": "telefone fixo"}
    blocked = [
        name for key, name in types.items() if rules.enabled and getattr(rules, key)
    ]
    muted = sum(not on for on in rules.formats.values())
    return "; ".join(
        [
            "aprovação: "
            + (
                ", ".join(n for k, n in KINDS.items() if body.requires_approval(k))
                or "nenhum"
            ),
            f"prazo {body.review_hours} h",
            f"fila até {body.max_pending_per_kind} por tipo",
            f"apaga o que passar de {body.expire_days} dias na fila"
            if body.expire_days
            else "nada vence na fila",
            f"links: {'seguram para aprovação' if body.hold_links else 'não seguram'}",
            f"palavras bloqueadas: {len(body.blocked_terms)}",
            f"dados bloqueados: {', '.join(blocked) or 'nenhum'}"
            + (f" (grafias desligadas: {muted})" if blocked and muted else ""),
            f"e-mail @unb.br {'liberado' if rules.allow_unb_email else 'bloqueado'}",
            f"texto dos materiais: {'lido' if rules.scan_files else 'não lido'}",
            f"exceções: {len(rules.exceptions)}",
        ]
    )
