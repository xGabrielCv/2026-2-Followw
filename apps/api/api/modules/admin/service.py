"""Painel do administrador: uso, recursos da instância, moderação, dados e controle do sistema.

Fica fora do app e do OpenAPI. Nada aqui identifica aluno: o uso é contado por chaves anônimas
por período, e o conteúdo da comunidade já não guarda autor.
"""

import os
import platform
import shutil
import sys
import time
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

import psutil
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from api import academic_calendar
from api.core.config import settings
from api.crypto import matches
from api.db.main import DatabaseDep
from api.db.models import (
    ActiveUser,
    AdminLog,
    Classroom,
    ForumPost,
    LostPhoto,
    Material,
    MaterialRejection,
    ModerationReview,
    PendingSubmission,
    Professor,
    ProfessorReview,
    Report,
    SharedStatistics,
    Subject,
    SystemFlag,
    SystemText,
    Tutorial,
)
from api.flags import (
    COMPATIBLE_MENU_TABS,
    EXCLUSIVE_FLAGS,
    FLAGS,
    MENU,
    MENU_GROUPS,
    TEXTS,
    flags,
    menu,
    menu_order,
    reset_menu_order,
    save_menu_layout,
    save_menu_order,
    texts,
)
from api.inline import inline
from api.modules.admin.models import AdminAccount, AdminSession
from api.modules.admin.permissions import Principal
from api.modules.auth.account import periods
from api.modules.logs.models import AppEvent
from api.modules.materials import av as material_av
from api.modules.materials.service import oldest_semester, purge_expired
from api.modules.reports.service import TARGETS, delete_target
from api.storage import material_storage
from api.unb_channels import OfficialChannel, read_channels, save_channels

_STARTED = time.time()
_PROCESS = psutil.Process(os.getpid())
_PROCESS.cpu_percent(interval=None)
psutil.cpu_percent(interval=None)
ContentType = Literal[
    "review",
    "group",
    "material",
    "post",
    "reply",
    "tutorial",
    "notice",
    "material_request",
    "report",
]
_MODELS: dict[str, Any] = {**TARGETS, "report": Report}
_LABELS = {
    "review": "avaliações",
    "group": "grupos",
    "material": "materiais",
    "post": "publicações",
    "reply": "respostas",
    "tutorial": "guias",
    "notice": "achados e perdidos",
    "material_request": "pedidos de material",
    "report": "denúncias",
}
# Uso anônimo e denúncias resolvidas não precisam ficar para sempre.
_ACTIVITY_DAYS = 400
_RESOLVED_REPORTS_DAYS = 180
_SEARCH_WINDOW = 5000


class Overview(BaseModel):
    environment: str
    demo_data: bool
    python: str
    platform: str
    hostname_hint: str
    uptime_seconds: int
    process: dict[str, float]
    system: dict[str, float]
    database_bytes: int
    database_connections: int
    tables: list[dict[str, Any]]
    materials_bytes: int
    materials_files: int
    clamav_enabled: bool = False
    scanner_engines: list[str] = []
    material_rejections_count: int = 0
    counts: dict[str, int]
    pending: dict[str, int]
    users: dict[str, int]
    flags: dict[str, bool]
    menu: list[dict[str, Any]]
    menu_groups: list[str]
    texts: list[dict[str, Any]]


class Series(BaseModel):
    days: list[str]
    series: dict[str, list[int]]
    weeks: list[dict[str, Any]]
    months: list[dict[str, Any]]
    totals: dict[str, int]


class Breakdown(BaseModel):
    ratings: list[int]
    attendance: dict[str, int]
    materials_by_kind: dict[str, int]
    posts_by_campus: dict[str, int]
    posts_by_kind: dict[str, int]
    top_subjects: list[dict[str, Any]]
    tutorials_by_category: dict[str, int]
    reports_by_reason: dict[str, int]


class Row(BaseModel):
    id: uuid.UUID
    type: str
    title: str
    detail: str | None
    tags: list[str]
    created_at: datetime
    # Anexos, para abrir sem sair da lista.
    photos: int = 0
    mime: str | None = None
    filename: str | None = None
    # Campos extras usados na conferência, busca e filtro de spam (ex.: dicas da avaliação, texto do guia).
    extra_texts: list[str] = Field(default_factory=list)


class Page(BaseModel):
    items: list[Row]
    total: int
    page: int
    page_size: int


class ReportView(BaseModel):
    id: uuid.UUID
    target_type: str
    target_id: uuid.UUID
    reason: str
    message: str | None
    status: str
    created_at: datetime
    preview: str | None


class TutorialView(BaseModel):
    id: uuid.UUID
    title: str
    summary: str
    body: str
    category: str
    status: str
    created_at: datetime


class TutorialEdit(BaseModel):
    title: str
    summary: str
    body: str
    category: str


async def _count(session: AsyncSession, model: Any, *where: Any) -> int:
    return (
        await session.scalar(select(func.count()).select_from(model).where(*where)) or 0
    )


def _row(kind: str, item: Any) -> Row:
    """Uma linha legível do conteúdo, já decifrado."""
    match kind:
        case "review":
            title = f"Nota {item.rating}" + (
                f" · {item.subject_code}" if item.subject_code else ""
            )
            return Row(
                id=item.id,
                type=kind,
                title=title,
                detail=item.comment,
                tags=[t for t in (item.attendance,) if t],
                created_at=item.created_at,
                extra_texts=[t for t in (item.tips, item.assessment_notes) if t],
            )
        case "group":
            return Row(
                id=item.id,
                type=kind,
                title=f"{item.platform} · posição {item.position + 1}",
                detail=item.url + (" (com senha)" if item.password else ""),
                tags=[],
                created_at=item.created_at,
            )
        case "material":
            return Row(
                id=item.id,
                type=kind,
                title=f"{item.subject_code} · {item.title}",
                detail=f"{item.filename} · {item.size // 1024} KB · {item.mime}",
                tags=[item.kind, item.semester]
                + ([f"turma {item.classroom_number}"] if item.classroom_number else []),
                created_at=item.created_at,
                mime=item.mime,
                filename=item.filename,
            )
        case "material_request":
            return Row(
                id=item.id,
                type=kind,
                title=f"{item.subject_code} · pedido de {item.kind}",
                detail=item.detail,
                tags=[
                    t
                    for t in (item.semester, item.professor, item.resolved, item.need)
                    if t
                ],
                created_at=item.created_at,
            )
        case "post":
            return Row(
                id=item.id,
                type=kind,
                title=item.title,
                detail=item.body,
                tags=[t for t in (item.kind, item.campus, item.subject_code) if t]
                + [f"{item.reply_count} respostas"],
                created_at=item.created_at,
            )
        case "reply":
            return Row(
                id=item.id,
                type=kind,
                title=f"Resposta em {item.post_id}",
                detail=item.body,
                tags=[],
                created_at=item.created_at,
            )
        case "notice":
            import json

            data = json.loads(item.details)
            return Row(
                id=item.id,
                type=kind,
                title=data.get("other_item") or data["item"],
                detail=" · ".join(str(value) for value in data.values() if value),
                tags=[item.campus, item.kind, item.status],
                created_at=item.created_at,
            )
        case "tutorial":
            return Row(
                id=item.id,
                type=kind,
                title=item.title,
                detail=item.summary,
                tags=[item.category, item.status],
                created_at=item.created_at,
                extra_texts=[item.body] if item.body else [],
            )
        case "report":
            return Row(
                id=item.id,
                type=kind,
                title=f"{item.reason} · {item.target_type}",
                detail=item.message,
                tags=[item.status],
                created_at=item.created_at,
            )
    raise HTTPException(404, "Tipo desconhecido.")


def _text(row: Row) -> list[str | None]:
    return [row.title, row.detail, *row.tags, *row.extra_texts]


async def _with_photos(session: AsyncSession, kind: str, rows: list[Row]) -> list[Row]:
    if kind == "notice" and rows:
        counts = dict(
            (
                await session.execute(
                    select(LostPhoto.item_id, func.count())
                    .where(LostPhoto.item_id.in_([row.id for row in rows]))
                    .group_by(LostPhoto.item_id)
                )
            ).all()
        )
        for row in rows:
            row.photos = counts.get(row.id, 0)
    return rows


async def _preview(
    session: AsyncSession, target_type: str, target_id: uuid.UUID
) -> str | None:
    item = await session.get(_MODELS[target_type], target_id)
    if item is None:
        return None
    row = _row(target_type, item)
    return f"{row.title}: {row.detail or ''}"[:500]


async def _previews(
    session: AsyncSession, targets: list[tuple[str, uuid.UUID]]
) -> dict[tuple[str, uuid.UUID], str]:
    by_type: dict[str, set[uuid.UUID]] = {}
    for target_type, target_id in targets:
        if target_type in _MODELS:
            by_type.setdefault(target_type, set()).add(target_id)
    found: dict[tuple[str, uuid.UUID], str] = {}
    for target_type, ids in by_type.items():
        model = _MODELS[target_type]
        for item in await session.scalars(select(model).where(model.id.in_(ids))):
            row = _row(target_type, item)
            found[(target_type, item.id)] = f"{row.title}: {row.detail or ''}"[:500]
    return found


async def log(
    session: AsyncSession,
    action: str,
    target_type: str | None = None,
    target_id: object = None,
    detail: str | None = None,
    *,
    actor: Principal | AdminAccount | None = None,
    content_proof: str | None = None,
) -> None:
    session.add(
        AdminLog(
            action=action,
            target_type=target_type,
            target_id=str(target_id) if target_id is not None else None,
            detail=detail,
            actor_id=actor.id if actor else None,
            actor_role=actor.role if actor else None,
            content_proof=content_proof,
        )
    )


def _day_range(days: int) -> list[date]:
    today = academic_calendar.today()
    return [today - timedelta(days=offset) for offset in range(days - 1, -1, -1)]


class AdminService:
    def __init__(self, db: DatabaseDep, request: Request) -> None:
        self._db = db
        self._actor = getattr(request.state, "admin", None)

    async def _log(self, session: AsyncSession, *args, **kwargs) -> None:
        await log(session, *args, **kwargs, actor=self._actor)

    async def overview(self) -> Overview:
        process = _PROCESS
        with process.oneshot():
            memory = process.memory_info().rss
            cpu = process.cpu_percent(interval=None)
            threads = process.num_threads()
        disk = shutil.disk_usage(
            settings.materials_dir if os.path.exists(settings.materials_dir) else "."
        )
        virtual = psutil.virtual_memory()
        load = os.getloadavg() if hasattr(os, "getloadavg") else (0.0, 0.0, 0.0)
        day, week, month = periods(academic_calendar.today())

        async def read(session: AsyncSession) -> tuple:
            size = await session.scalar(
                text("SELECT pg_database_size(current_database())")
            )
            connections = await session.scalar(
                text(
                    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
                )
            )
            tables = [
                {"table": name, "rows": rows, "bytes": total}
                for name, rows, total in (
                    await session.execute(
                        text(
                            "SELECT relname, n_live_tup, pg_total_relation_size(relid) "
                            "FROM pg_stat_user_tables ORDER BY 3 DESC LIMIT 12"
                        )
                    )
                ).all()
            ]
            counts = {_LABELS[k]: await _count(session, m) for k, m in _MODELS.items()}
            counts |= {
                "turmas com índices liberados": await session.scalar(
                    select(func.count(func.distinct(SharedStatistics.classroom_id)))
                )
                or 0,
                "turmas": await _count(session, Classroom),
                "turmas abertas por alunos": await _count(
                    session, Classroom, Classroom.front_end_id.is_not(None)
                ),
                "matérias": await _count(session, Subject),
                "docentes": await _count(session, Professor),
            }
            pending = {
                "denúncias": await _count(session, Report, Report.status == "pending"),
                "guias": await _count(session, Tutorial, Tutorial.status == "pending"),
                "envios": await _count(session, PendingSubmission),
            }
            users = {
                "hoje": await _count(session, ActiveUser, ActiveUser.period == day),
                "esta semana": await _count(
                    session, ActiveUser, ActiveUser.period == week
                ),
                "este mês": await _count(
                    session, ActiveUser, ActiveUser.period == month
                ),
            }
            return (
                size or 0,
                connections or 0,
                tables,
                counts,
                pending,
                users,
                await flags(session),
                (await menu(session), await menu_order(session), await texts(session)),
            )

        (
            size,
            connections,
            tables,
            counts,
            pending,
            users,
            current,
            (visible, order, links),
        ) = await self._db.read(read)
        storage = material_storage()
        from api.modules.materials import scanner as material_scanner

        rejections_count = await self._db.read(
            lambda session: session.scalar(
                select(func.count()).select_from(MaterialRejection)
            )
        )
        return Overview(
            environment=settings.environment,
            demo_data=settings.demo_data,
            python=sys.version.split()[0],
            platform=platform.platform(),
            hostname_hint=platform.node()[:3] + "…" if platform.node() else "",
            uptime_seconds=int(time.time() - _STARTED),
            process={"memory_bytes": memory, "cpu_percent": cpu, "threads": threads},
            system={
                "cpu_percent": psutil.cpu_percent(interval=None),
                "cpus": psutil.cpu_count() or 0,
                "load_1m": load[0],
                "load_5m": load[1],
                "memory_percent": virtual.percent,
                "memory_used_bytes": virtual.used,
                "memory_total_bytes": virtual.total,
                "disk_free_bytes": disk.free,
                "disk_total_bytes": disk.total,
                "boot_seconds": int(time.time() - psutil.boot_time()),
            },
            database_bytes=size,
            database_connections=connections,
            tables=tables,
            materials_bytes=await storage.usage(),
            materials_files=counts[_LABELS["material"]],
            clamav_enabled=material_av.enabled(),
            scanner_engines=material_scanner.active_engines(),
            material_rejections_count=rejections_count or 0,
            counts=counts,
            pending=pending,
            users=users,
            flags=current,
            menu_groups=list(order),
            menu=[
                {
                    "key": key,
                    "label": MENU[key][0],
                    "visible": visible[key],
                    "group": group,
                }
                for group, keys in order.items()
                for key in keys
            ],
            texts=[
                {"key": key, "label": label, "value": links[key]}
                for key, (label, _) in TEXTS.items()
            ],
        )

    async def series(self, days: int) -> Series:
        """Uso e conteúdo novo por dia; aparelhos diferentes por semana e por mês."""
        range_ = _day_range(days)
        start = datetime.combine(range_[0], datetime.min.time(), UTC)

        async def read(session: AsyncSession) -> Series:
            active = dict(
                (
                    await session.execute(
                        select(ActiveUser.period, func.count())
                        .where(
                            ActiveUser.period.in_(
                                [f"d:{d.isoformat()}" for d in range_]
                            )
                        )
                        .group_by(ActiveUser.period)
                    )
                ).all()
            )
            series = {
                "alunos ativos": [active.get(f"d:{d.isoformat()}", 0) for d in range_]
            }
            totals = {}
            for kind, model in _MODELS.items():
                created = func.date(
                    func.timezone("America/Sao_Paulo", model.created_at)
                )
                rows = dict(
                    (
                        await session.execute(
                            select(created, func.count())
                            .where(model.created_at >= start)
                            .group_by(created)
                        )
                    ).all()
                )
                series[_LABELS[kind]] = [rows.get(d, 0) for d in range_]
                totals[_LABELS[kind]] = sum(series[_LABELS[kind]])
            weekly = (
                await session.execute(
                    select(ActiveUser.period, func.count())
                    .where(ActiveUser.period.like("w:%"))
                    .group_by(ActiveUser.period)
                    .order_by(ActiveUser.period.desc())
                    .limit(26)
                )
            ).all()
            monthly = (
                await session.execute(
                    select(ActiveUser.period, func.count())
                    .where(ActiveUser.period.like("m:%"))
                    .group_by(ActiveUser.period)
                    .order_by(ActiveUser.period.desc())
                    .limit(24)
                )
            ).all()
            totals["alunos ativos (soma dos dias)"] = sum(series["alunos ativos"])
            return Series(
                days=[d.isoformat() for d in range_],
                series=series,
                weeks=[{"period": p[2:], "users": n} for p, n in reversed(weekly)],
                months=[{"period": p[2:], "users": n} for p, n in reversed(monthly)],
                totals=totals,
            )

        return await self._db.read(read)

    async def breakdown(self) -> Breakdown:
        async def grouped(session: AsyncSession, column: Any) -> dict[str, int]:
            rows = (
                await session.execute(select(column, func.count()).group_by(column))
            ).all()
            return {
                str(key) if key is not None else "sem": count for key, count in rows
            }

        async def read(session: AsyncSession) -> Breakdown:
            buckets = [0] * 10
            for rating, count in (
                await session.execute(
                    select(ProfessorReview.rating, func.count()).group_by(
                        ProfessorReview.rating
                    )
                )
            ).all():
                buckets[min(rating // 10, 9)] += count
            materials = select(
                Material.subject_code.label("code"), func.count().label("n")
            ).group_by(Material.subject_code)
            posts = (
                select(ForumPost.subject_code.label("code"), func.count().label("n"))
                .where(ForumPost.subject_code.is_not(None))
                .group_by(ForumPost.subject_code)
            )
            union = materials.union_all(posts).subquery()
            top = (
                await session.execute(
                    select(union.c.code, func.sum(union.c.n))
                    .group_by(union.c.code)
                    .order_by(func.sum(union.c.n).desc())
                    .limit(10)
                )
            ).all()
            return Breakdown(
                ratings=buckets,
                attendance=await grouped(session, ProfessorReview.attendance),
                materials_by_kind=await grouped(session, Material.kind),
                posts_by_campus=await grouped(session, ForumPost.campus),
                posts_by_kind=await grouped(session, ForumPost.kind),
                top_subjects=[{"code": code, "items": int(n)} for code, n in top],
                tutorials_by_category=await grouped(session, Tutorial.category),
                reports_by_reason=await grouped(session, Report.reason),
            )

        return await self._db.read(read)

    async def content(
        self,
        kind: ContentType,
        *,
        q: str | None,
        status: str | None,
        subject: str | None,
        days: int | None,
        page: int,
        page_size: int,
        order: Literal["newest", "oldest"] = "newest",
    ) -> Page:
        model = _MODELS[kind]

        async def read(session: AsyncSession) -> Page:
            created = model.created_at
            query = select(model).order_by(
                created.desc() if order == "newest" else created, model.id
            )
            if status and hasattr(model, "status"):
                query = query.where(model.status == status)
            if subject and hasattr(model, "subject_code"):
                query = query.where(model.subject_code == subject.upper())
            if days:
                query = query.where(
                    model.created_at >= datetime.now(UTC) - timedelta(days=days)
                )
            if q:
                # O conteúdo é cifrado no banco: a busca é feita já decifrado.
                rows = [
                    row
                    for item in await session.scalars(query.limit(_SEARCH_WINDOW))
                    if matches(q, *_text(row := _row(kind, item)))
                ]
                start = (page - 1) * page_size
                return Page(
                    items=await _with_photos(
                        session, kind, rows[start : start + page_size]
                    ),
                    total=len(rows),
                    page=page,
                    page_size=page_size,
                )
            total = await session.scalar(
                select(func.count()).select_from(query.order_by(None).subquery())
            )
            items = await session.scalars(
                query.offset((page - 1) * page_size).limit(page_size)
            )
            return Page(
                items=await _with_photos(
                    session, kind, [_row(kind, item) for item in items]
                ),
                total=total or 0,
                page=page,
                page_size=page_size,
            )

        return await self._db.read(read)

    async def content_counts(self) -> dict[str, int]:
        async def read(session: AsyncSession) -> dict[str, int]:
            return {
                kind: await _count(session, model) for kind, model in _MODELS.items()
            }

        return await self._db.read(read)

    async def notice_photo(self, content_id: uuid.UUID, position: int) -> str:
        async def read(session: AsyncSession):
            value = await session.scalar(
                select(LostPhoto.content).where(
                    LostPhoto.item_id == content_id, LostPhoto.position == position
                )
            )
            if value is None:
                raise HTTPException(404, "Foto indisponível.")
            return value

        return await self._db.read(read)

    async def detail(self, kind: ContentType, content_id: uuid.UUID) -> dict[str, Any]:
        """Todos os campos do item, decifrados, menos as chaves anônimas de autoria."""
        model = _MODELS[kind]
        # pelo fim do nome, e não por uma lista: uma coluna nova já nasce escondida
        hidden = ("_key", "_hash", "sha256")

        async def read(session: AsyncSession) -> dict[str, Any]:
            item = await session.get(model, content_id)
            if item is None:
                raise HTTPException(404, "Conteúdo não encontrado.")
            data = {
                column.key: getattr(item, column.key)
                for column in model.__mapper__.column_attrs
                if not column.key.endswith(hidden)
            }
            if kind == "notice":
                data["photo_count"] = await session.scalar(
                    select(func.count())
                    .select_from(LostPhoto)
                    .where(LostPhoto.item_id == content_id)
                )
            return data

        return await self._db.read(read)

    async def _delete(
        self,
        session: AsyncSession,
        kind: ContentType,
        content_id: uuid.UUID,
        reason: str | None,
    ) -> bool:
        row = await session.get(_MODELS[kind], content_id)
        proof = (
            (
                getattr(row, "uploader_key", None)
                or getattr(row, "author_key", None)
                or getattr(row, "token_hash", None)
            )
            if row
            else None
        )
        if kind == "report":
            result = await session.execute(
                delete(Report).where(Report.id == content_id)
            )
            found = bool(result.rowcount)
        else:
            found = await delete_target(session, kind, content_id)
        if found:
            await session.execute(
                delete(ModerationReview).where(
                    ModerationReview.kind == kind,
                    ModerationReview.target_id == content_id,
                )
            )
            await self._log(
                session, "delete", kind, content_id, reason, content_proof=proof
            )
        return found

    async def delete(
        self, kind: ContentType, content_id: uuid.UUID, reason: str | None
    ) -> None:
        async def write(session: AsyncSession) -> None:
            if not await self._delete(session, kind, content_id, reason):
                raise HTTPException(404, "Conteúdo não encontrado.")

        await self._db.write(write)

    async def delete_many(
        self, kind: ContentType, ids: list[uuid.UUID], reason: str | None
    ) -> int:
        async def write(session: AsyncSession) -> int:
            removed = 0
            for content_id in ids:
                removed += await self._delete(session, kind, content_id, reason)
            return removed

        return await self._db.write(write)

    async def material_file(self, material_id: uuid.UUID) -> tuple[Material, bytes]:
        material = await self._db.read(
            lambda session: session.get(Material, material_id)
        )
        data = await material_storage().read(material.storage_key) if material else None
        if material is None or data is None:
            raise HTTPException(404, "Arquivo não encontrado.")
        return material, data

    async def edit_tutorial(self, tutorial_id: uuid.UUID, body: TutorialEdit) -> None:
        async def write(session: AsyncSession) -> None:
            tutorial = await session.get(Tutorial, tutorial_id)
            if tutorial is None:
                raise HTTPException(404, "Guia não encontrado.")
            tutorial.title = body.title
            tutorial.summary = body.summary
            tutorial.body = body.body
            tutorial.category = body.category
            await self._log(session, "tutorial.edit", "tutorial", tutorial_id)

        await self._db.write(write)

    async def set_flag(self, key: str, enabled: bool) -> dict[str, bool]:
        if key not in FLAGS:
            raise HTTPException(404, "Opção desconhecida.")

        async def write(session: AsyncSession) -> dict[str, bool]:
            changes = {key: enabled}
            if enabled and key in EXCLUSIVE_FLAGS:
                changes[EXCLUSIVE_FLAGS[key]] = False
            for name, value in changes.items():
                flag = await session.get(SystemFlag, name)
                if flag is None:
                    session.add(SystemFlag(key=name, enabled=value))
                else:
                    flag.enabled = value
                await self._log(
                    session, "flag.on" if value else "flag.off", "flag", name
                )
            await session.flush()
            return await flags(session)

        result = await self._db.write(write)
        if key == "dpo_preliminar":
            from api.modules.public_courses.service import invalidate_preliminary_policy

            invalidate_preliminary_policy()
        return result

    async def reorder_menu(
        self, group: str, keys: list[str], *, actor: AdminAccount | None = None
    ) -> None:
        async def write(session: AsyncSession) -> None:
            await save_menu_order(session, group, keys)
            await log(session, "menu.reorder", "menu", group, actor=actor)

        await self._db.write(write)

    async def save_menu_layout(
        self,
        groups: dict[str, list[str]],
        visible: dict[str, bool] | None = None,
        *,
        actor: AdminAccount | None = None,
    ) -> None:
        async def write(session: AsyncSession) -> None:
            await save_menu_layout(session, groups, visible)
            await log(session, "menu.layout", "menu", "organizacao", actor=actor)

        await self._db.write(write)

    async def reset_main_menu(self, *, actor: AdminAccount | None = None) -> None:
        defaults = {tab: list(MENU_GROUPS[tab]) for tab in COMPATIBLE_MENU_TABS}
        visibility = {key: MENU[key][1] for keys in defaults.values() for key in keys}
        await self.save_menu_layout(defaults, visibility, actor=actor)

    async def reset_menu(self, *, actor: AdminAccount | None = None) -> None:
        async def write(session: AsyncSession) -> None:
            await reset_menu_order(session)
            await log(session, "menu.reset", "menu", "ordem", actor=actor)

        await self._db.write(write)

    async def set_menu(self, key: str, visible: bool) -> dict[str, bool]:
        if key not in MENU:
            raise HTTPException(404, "Cartão desconhecido.")

        async def write(session: AsyncSession) -> dict[str, bool]:
            flag = await session.get(SystemFlag, f"menu.{key}")
            if flag is None:
                session.add(SystemFlag(key=f"menu.{key}", enabled=visible))
            else:
                flag.enabled = visible
            await self._log(
                session, "menu.show" if visible else "menu.hide", "menu", key
            )
            await session.flush()
            return await menu(session)

        return await self._db.write(write)

    async def set_text(self, key: str, value: str) -> dict[str, str]:
        if key not in TEXTS:
            raise HTTPException(404, "Texto desconhecido.")

        async def write(session: AsyncSession) -> dict[str, str]:
            text_row = await session.get(SystemText, key)
            if text_row is None:
                session.add(SystemText(key=key, value=value))
            else:
                text_row.value = value
            await self._log(
                session, "text.set", "text", key, "alterado" if value else "removido"
            )
            await session.flush()
            return await texts(session)

        return await self._db.write(write)

    async def official_channels(self) -> list[OfficialChannel]:
        return await self._db.read(read_channels)

    async def set_official_channels(self, channels: list[OfficialChannel]) -> None:
        async def write(session: AsyncSession) -> None:
            await save_channels(session, channels)
            await self._log(
                session, "unb_channels.set", "config", detail=str(len(channels))
            )

        await self._db.write(write)

    async def maintenance_preview(self) -> dict[str, int]:
        """Quantos itens vencidos ou encerrados seriam removidos pela limpeza."""

        async def read(session: AsyncSession) -> dict[str, int]:
            now = datetime.now(UTC)
            oldest = academic_calendar.today() - timedelta(days=_ACTIVITY_DAYS)
            materials = await _count(
                session, Material, Material.semester < oldest_semester()
            )
            activity = await _count(
                session,
                ActiveUser,
                ActiveUser.period < f"d:{oldest.isoformat()}",
                ActiveUser.period.like("d:%"),
            )
            reports = await _count(
                session,
                Report,
                Report.status != "pending",
                Report.resolved_at < now - timedelta(days=_RESOLVED_REPORTS_DAYS),
            )
            sessions = await _count(
                session,
                AdminSession,
                (AdminSession.revoked.is_(True)) | (AdminSession.expires_at <= now),
            )
            windows = (
                await session.scalar(
                    text(
                        "SELECT count(*) FROM rate_windows WHERE window_start < :cutoff"
                    ),
                    {"cutoff": int(time.time()) - 86400},
                )
                or 0
            )
            events = await _count(
                session,
                AppEvent,
                AppEvent.at < now - timedelta(days=settings.log_retention_days),
            )
            return {
                "materiais vencidos": materials,
                "registros de uso antigos": activity,
                "denúncias resolvidas antigas": reports,
                "sessões administrativas encerradas": sessions,
                "janelas de cota vencidas": int(windows),
                "eventos técnicos vencidos": events,
            }

        return await self._db.read(read)

    async def maintenance(self) -> dict[str, int]:
        """Apaga o que já venceu: materiais fora da janela, uso antigo, denúncias e efêmeros."""

        async def write(session: AsyncSession) -> dict[str, int]:
            now = datetime.now(UTC)
            materials = await purge_expired(session, material_storage())
            oldest = academic_calendar.today() - timedelta(days=_ACTIVITY_DAYS)
            activity = await session.execute(
                delete(ActiveUser).where(
                    ActiveUser.period < f"d:{oldest.isoformat()}",
                    ActiveUser.period.like("d:%"),
                )
            )
            reports = await session.execute(
                delete(Report).where(
                    Report.status != "pending",
                    Report.resolved_at < now - timedelta(days=_RESOLVED_REPORTS_DAYS),
                )
            )
            sessions = await session.execute(
                delete(AdminSession).where(
                    (AdminSession.revoked.is_(True)) | (AdminSession.expires_at <= now)
                )
            )
            windows = await session.execute(
                text("DELETE FROM rate_windows WHERE window_start < :cutoff"),
                {"cutoff": int(time.time()) - 86400},
            )
            events = await session.execute(
                delete(AppEvent).where(
                    AppEvent.at < now - timedelta(days=settings.log_retention_days)
                )
            )
            result = {
                "materiais vencidos": materials,
                "registros de uso antigos": activity.rowcount or 0,
                "denúncias resolvidas antigas": reports.rowcount or 0,
                "sessões administrativas encerradas": sessions.rowcount or 0,
                "janelas de cota vencidas": windows.rowcount or 0,
                "eventos técnicos vencidos": events.rowcount or 0,
            }
            await self._log(session, "maintenance", detail=str(result))
            return result

        return await self._db.write(write)

    async def record(self, action: str) -> None:
        await self._db.write(lambda session: self._log(session, action))


AdminServiceDep = Annotated[AdminService, inline(AdminService)]
