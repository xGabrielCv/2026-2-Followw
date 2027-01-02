"""Central da comunidade: todo o conteúdo que os alunos enviam, num lugar só.

Reaproveita o que já existe (fila de aprovação prévia, denúncias, exclusão e prévia de arquivos) e
acrescenta o que faltava: o conteúdo publicado fica "novo" até a administração conferir, quem confere
aprova, edita ou exclui, e o que tem 2 ou mais denúncias sobe na prioridade. O filtro de spam só
sinaliza por padrão; a administração escolhe se segura ou recusa.

Nada aqui guarda autoria: a conferência só anota tipo, id e um resumo (hash) do texto.
"""

import hashlib
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from anyio import to_thread
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import Date, and_, case, cast, delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from api import community_limits
from api.academic_calendar import now as brasilia_now
from api.core.config import settings
from api.db.main import DatabaseDep
from api.db.models import (
    ClassroomGroup,
    DemoRecord,
    ForumPost,
    ForumReply,
    LostItem,
    Material,
    MaterialRejection,
    MaterialRequest,
    ModerationReview,
    PendingSubmission,
    ProfessorReview,
    Report,
    SharedStatistics,
    SystemText,
    Tutorial,
)
from api.modules.admin import auth
from api.modules.admin.approvals import _tutorial_view, _view
from api.modules.admin.demo import _unavailable
from api.modules.admin.mfa import totp_counter
from api.modules.admin.models import AdminAccount
from api.modules.admin.service import _MODELS, _row, _with_photos, log
from api.modules.class_groups.service import GroupLink
from api.modules.community.review_queue import (
    KINDS as APPROVAL_KINDS,
)
from api.modules.community.review_queue import (
    SETTINGS_KEY,
    ModerationSettings,
    discard,
    read_settings,
)
from api.modules.community.spam import SpamRules, analyze
from api.modules.lost_items.router import Details
from api.modules.materials import scanner
from api.modules.materials.service import _SANITIZERS, delete_material
from api.storage import material_storage

router = APIRouter(dependencies=[auth.require_permission("moderate")])

HUB_KEY = "community_hub"
# Tipo do painel -> tipo da fila de aprovação prévia (o pedido de material não passa por ela).
HUB_KINDS: dict[str, tuple[str, str | None]] = {
    "review": ("Avaliações de docentes", "review"),
    "post": ("Dúvidas e posts", "forum_post"),
    "reply": ("Respostas do fórum", "forum_reply"),
    "material": ("Materiais das matérias", "material"),
    "notice": ("Achados e perdidos", "lost_item"),
    "group": ("Grupos das turmas", "class_group"),
    "tutorial": ("Guias da UnB", "tutorial"),
    "material_request": ("Pedidos de material", None),
}
HubKind = Literal[
    "review",
    "post",
    "reply",
    "material",
    "notice",
    "group",
    "tutorial",
    "material_request",
]
Filter = Literal[
    "novo",
    "pendente",
    "prioridade",
    "reportado",
    "suspeito",
    "aprovado",
    "alterado",
    "todos",
]
SPAM_SCAN = 150  # quantos itens recentes o filtro de spam examina ao listar "suspeitos"
SUSPECT_SCORE = 40


class HubSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # Com este número de denúncias abertas (ou mais) o item sobe na prioridade.
    strong_reports: int = Field(default=2, ge=1, le=20)


async def read_hub(session: AsyncSession) -> HubSettings:
    row = await session.get(SystemText, HUB_KEY)
    try:
        return HubSettings.model_validate_json(row.value) if row else HubSettings()
    except ValidationError:
        return HubSettings()


def _model(kind: str):
    return _MODELS[kind]


def _published(kind: str):
    """Condição do que já está no ar (guias aprovados; o resto não tem estado)."""
    model = _model(kind)
    return model.status == "approved" if kind == "tutorial" else None


def _content_hash(row: Any) -> str:
    # O número de respostas e a situação do aviso mudam sem ninguém mexer no texto.
    tags = row.tags[:-1] if row.type in {"post", "notice"} else row.tags
    raw = "|".join([row.title or "", row.detail or "", *tags, *row.extra_texts])
    return hashlib.sha256(raw.encode()).hexdigest()[:24]


def _today_start() -> datetime:
    local = brasilia_now().replace(hour=0, minute=0, second=0, microsecond=0)
    return local.astimezone(UTC)


def _scope(query, kind: str):
    condition = _published(kind)
    return query.where(condition) if condition is not None else query


# ---------------------------------------------------------------- visão geral


async def _open_reports(
    session: AsyncSession, kind: str, ids: list[uuid.UUID] | None = None
) -> dict[uuid.UUID, list[Report]]:
    query = select(Report).where(Report.target_type == kind, Report.status == "pending")
    if ids is not None:
        query = query.where(Report.target_id.in_(ids))
    found: dict[uuid.UUID, list[Report]] = {}
    for report in await session.scalars(query.order_by(Report.created_at.desc())):
        found.setdefault(report.target_id, []).append(report)
    return found


SERIES_DAYS = 14


async def _series(session: AsyncSession, model: Any, where: list) -> list[int]:
    """Envios por dia nos últimos 14 dias (dia de Brasília), do mais antigo ao de hoje."""
    tz = ZoneInfo("America/Sao_Paulo")
    today = datetime.now(tz).date()
    first = today - timedelta(days=SERIES_DAYS - 1)
    first_utc = datetime(first.year, first.month, first.day, tzinfo=tz).astimezone(UTC)
    local = cast(func.timezone("America/Sao_Paulo", model.created_at), Date)
    found = dict(
        (
            await session.execute(
                select(local, func.count())
                .where(*where, model.created_at >= first_utc)
                .group_by(local)
            )
        ).all()
    )
    return [int(found.get(first + timedelta(days=n), 0)) for n in range(SERIES_DAYS)]


@router.get("/overview")
async def overview(db: DatabaseDep) -> dict[str, Any]:
    async def read(session: AsyncSession) -> dict[str, Any]:
        hub = await read_hub(session)
        moderation = await read_settings(session)
        today = _today_start()
        pending_by_kind = dict(
            (
                await session.execute(
                    select(PendingSubmission.kind, func.count()).group_by(
                        PendingSubmission.kind
                    )
                )
            ).all()
        )
        pending_tutorials = int(
            await session.scalar(
                select(func.count())
                .select_from(Tutorial)
                .where(Tutorial.status == "pending")
            )
            or 0
        )
        reports_by_kind: dict[str, dict[uuid.UUID, int]] = {}
        for target_type, target_id, number in (
            await session.execute(
                select(Report.target_type, Report.target_id, func.count())
                .where(Report.status == "pending")
                .group_by(Report.target_type, Report.target_id)
            )
        ).all():
            reports_by_kind.setdefault(target_type, {})[target_id] = int(number)
        cards = []
        for kind, (label, approval_kind) in HUB_KINDS.items():
            model = _model(kind)
            scope = _published(kind)
            where = [] if scope is None else [scope]
            total_row, new_today_row = (
                await session.execute(
                    select(
                        func.count(),
                        func.count().filter(model.created_at >= today),
                    )
                    .select_from(model)
                    .where(*where)
                )
            ).one()
            total = int(total_row or 0)
            new_today = int(new_today_row or 0)
            reviewed = int(
                await session.scalar(
                    select(func.count())
                    .select_from(model)
                    .join(
                        ModerationReview,
                        and_(
                            ModerationReview.kind == kind,
                            ModerationReview.target_id == model.id,
                        ),
                    )
                    .where(*where)
                )
                or 0
            )
            if kind == "tutorial":
                pending = pending_tutorials
            elif approval_kind:
                pending = int(pending_by_kind.get(approval_kind, 0))
            else:
                pending = 0
            series = await _series(session, model, where)
            counts = reports_by_kind.get(kind, {})
            cards.append(
                {
                    "kind": kind,
                    "label": label,
                    "total": total,
                    "novos": max(0, total - reviewed),
                    "aprovados": reviewed,
                    "pendentes": pending,
                    "novos_hoje": new_today,
                    "serie": series,
                    "reportados": len(counts),
                    "prioridade": sum(
                        1 for n in counts.values() if n >= hub.strong_reports
                    ),
                    "approval": (
                        moderation.requires_approval(approval_kind)  # type: ignore[arg-type]
                        if approval_kind
                        else None
                    ),
                }
            )
        return {
            "cards": cards,
            "strong_reports": hub.strong_reports,
            "spam_mode": moderation.spam.mode,
            "totals": {
                "novos": sum(c["novos"] for c in cards),
                "pendentes": sum(c["pendentes"] for c in cards),
                "prioridade": sum(c["prioridade"] for c in cards),
                "novos_hoje": sum(c["novos_hoje"] for c in cards),
            },
        }

    return await db.read(read)


# ---------------------------------------------------------------- listas


def _spam_of(rules: SpamRules, row: Any) -> dict[str, Any]:
    verdict = analyze(rules, row.title, row.detail, *row.tags, *row.extra_texts)
    return {
        "score": verdict.score,
        "level": verdict.level,
        "reasons": verdict.reasons,
        "domains": verdict.domains,
    }


async def _enrich(
    session: AsyncSession,
    kind: str,
    rows: list[Any],
    states: dict[uuid.UUID, ModerationReview],
    hub: HubSettings,
    rules: SpamRules,
) -> list[dict[str, Any]]:
    rows = await _with_photos(session, kind, rows)
    reports = await _open_reports(session, kind, [row.id for row in rows])
    items = []
    for row in rows:
        review = states.get(row.id)
        open_reports = reports.get(row.id, [])
        reasons: dict[str, int] = {}
        for report in open_reports:
            reasons[report.reason] = reasons.get(report.reason, 0) + 1
        changed = bool(review and review.content_hash != _content_hash(row))
        items.append(
            {
                "id": str(row.id),
                "kind": kind,
                "title": row.title,
                "detail": row.detail,
                "tags": row.tags,
                "extra_texts": row.extra_texts,
                "created_at": row.created_at,
                "photos": row.photos,
                "mime": row.mime,
                "filename": row.filename,
                "file_url": f"/materials/{row.id}/file" if kind == "material" else None,
                "state": (
                    "novo"
                    if review is None
                    else "alterado"
                    if changed
                    else "editado"
                    if review.state == "edited"
                    else "aprovado"
                ),
                "reviewed_at": review.reviewed_at if review else None,
                "pending": False,
                "reports": {
                    "open": len(open_reports),
                    "reasons": reasons,
                    "messages": [r.message for r in open_reports if r.message][:3],
                },
                "priority": len(open_reports) >= hub.strong_reports,
                "spam": _spam_of(rules, row),
            }
        )
    return items


async def _pending_items(
    session: AsyncSession,
    kind: str,
    page: int,
    page_size: int,
    q: str | None,
    order: Literal["newest", "oldest"],
    rules: SpamRules,
) -> tuple[list[dict[str, Any]], int]:
    approval_kind = HUB_KINDS[kind][1]
    submissions = []
    if kind == "tutorial":
        query = select(Tutorial).where(Tutorial.status == "pending")
        ordering = (
            Tutorial.created_at.desc()
            if order == "newest"
            else Tutorial.created_at.asc()
        )
        if q:
            rows = await session.scalars(query.order_by(ordering).limit(500))
            submissions = [_tutorial_view(row) for row in rows]
        else:
            total = int(
                await session.scalar(select(func.count()).select_from(query.subquery()))
                or 0
            )
            rows = await session.scalars(
                query.order_by(ordering).offset((page - 1) * page_size).limit(page_size)
            )
            submissions = [_tutorial_view(row) for row in rows]
    elif approval_kind:
        query = select(PendingSubmission).where(PendingSubmission.kind == approval_kind)
        ordering = (
            PendingSubmission.created_at.desc()
            if order == "newest"
            else PendingSubmission.created_at.asc()
        )
        if q:
            rows = await session.scalars(query.order_by(ordering).limit(500))
            submissions = [await _view(session, row) for row in rows]
        else:
            total = int(
                await session.scalar(select(func.count()).select_from(query.subquery()))
                or 0
            )
            rows = await session.scalars(
                query.order_by(ordering).offset((page - 1) * page_size).limit(page_size)
            )
            submissions = [await _view(session, row) for row in rows]
    else:
        return [], 0
    items = []
    for sub in submissions:
        tags = [f"{k}: {v}" for k, v in sub.fields.items()]
        verdict = analyze(
            rules, sub.title, sub.detail, *(str(v) for v in sub.fields.values() if v)
        )
        items.append(
            {
                "id": str(sub.id),
                "kind": kind,
                "title": sub.title,
                "detail": sub.detail,
                "tags": tags,
                "created_at": sub.created_at,
                "photos": sub.photos,
                "mime": sub.file.mime if sub.file else None,
                "filename": sub.file.name if sub.file else None,
                "file_url": f"/approvals/{sub.id}/file" if sub.file else None,
                "photo_url_base": f"/approvals/{sub.id}/photos/",
                "state": "pendente",
                "reviewed_at": None,
                "pending": True,
                "action": sub.action,
                "reports": {"open": 0, "reasons": {}, "messages": []},
                "priority": False,
                "spam": {
                    "score": verdict.score,
                    "level": verdict.level,
                    "reasons": verdict.reasons,
                    "domains": verdict.domains,
                },
            }
        )
    if q:
        needle = q.casefold()
        items = [
            i
            for i in items
            if needle
            in " ".join([i["title"] or "", i["detail"] or "", *i["tags"]]).casefold()
        ]
        total = len(items)
        start = (page - 1) * page_size
        items = items[start : start + page_size]
    return items, total


@router.get("/items")
async def items(
    db: DatabaseDep,
    kind: HubKind,
    state: Filter = "novo",
    q: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
    order: Literal["newest", "oldest"] = "newest",
) -> dict[str, Any]:
    async def read(session: AsyncSession) -> dict[str, Any]:
        hub = await read_hub(session)
        rules = (await read_settings(session)).spam
        if state == "pendente":
            pending, total = await _pending_items(
                session, kind, page, page_size, q, order, rules
            )
            return {
                "items": pending,
                "total": total,
                "page": page,
                "page_size": page_size,
            }
        model = _model(kind)
        review = ModerationReview
        base = (
            select(model, review)
            .outerjoin(review, and_(review.kind == kind, review.target_id == model.id))
            .order_by(None)
        )
        base = _scope(base, kind)
        reported = await _open_reports(session, kind)
        reported_ids = [t for t, r in reported.items()]
        strong_ids = [t for t, r in reported.items() if len(r) >= hub.strong_reports]
        if state == "novo":
            base = base.where(review.target_id.is_(None))
        elif state in {"aprovado", "alterado"}:
            base = base.where(review.target_id.is_not(None))
        elif state == "reportado":
            base = base.where(model.id.in_(reported_ids or [uuid.uuid4()]))
        elif state == "prioridade":
            base = base.where(model.id.in_(strong_ids or [uuid.uuid4()]))
        created = model.created_at
        ordering = [
            case((model.id.in_(strong_ids or [uuid.uuid4()]), 0), else_=1),
            created.desc() if order == "newest" else created.asc(),
        ]
        if state in {"aprovado", "alterado"}:
            ordering = [review.reviewed_at.desc()]
        base = base.order_by(*ordering, model.id)
        needs_scan = bool(q) or state in {"suspeito", "alterado"}
        if not needs_scan:
            total = int(
                await session.scalar(
                    select(func.count()).select_from(base.order_by(None).subquery())
                )
                or 0
            )
            found = (
                await session.execute(
                    base.offset((page - 1) * page_size).limit(page_size)
                )
            ).all()
        else:
            window = SPAM_SCAN if state == "suspeito" else 2000
            if state == "suspeito":
                base = base.where(review.target_id.is_(None))
            found = (await session.execute(base.limit(window))).all()
        states = {item.id: rev for item, rev in found if rev is not None}
        rows = [_row(kind, item) for item, _ in found]
        enriched = await _enrich(session, kind, rows, states, hub, rules)
        if needs_scan:
            if q:
                needle = q.casefold()
                enriched = [
                    i
                    for i in enriched
                    if needle
                    in " ".join(
                        [
                            i["title"] or "",
                            i["detail"] or "",
                            *i["tags"],
                            *i.get("extra_texts", []),
                        ]
                    ).casefold()
                ]
            if state == "suspeito":
                enriched = [i for i in enriched if i["spam"]["score"] >= SUSPECT_SCORE]
                enriched.sort(key=lambda i: -i["spam"]["score"])
            if state == "alterado":
                enriched = [i for i in enriched if i["state"] == "alterado"]
            total = len(enriched)
            start = (page - 1) * page_size
            enriched = enriched[start : start + page_size]
        return {
            "items": enriched,
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    return await db.read(read)


# ---------------------------------------------------------------- detalhe e edição

EDITABLE: dict[str, dict[str, tuple[str, bool]]] = {
    "review": {
        "comment": ("Comentário", True),
        "tips": ("Dicas", True),
        "assessment_notes": ("Sobre as avaliações", True),
    },
    "post": {"title": ("Título", False), "body": ("Texto", True)},
    "reply": {"body": ("Texto", True)},
    "tutorial": {
        "title": ("Título", False),
        "summary": ("Resumo", True),
        "body": ("Texto", True),
    },
    "group": {"url": ("Link do grupo", False), "password": ("Senha", False)},
    "notice": {
        "other_item": ("Objeto", False),
        "description": ("Descrição", True),
        "other_place": ("Local", False),
        "other_handoff": ("Entrega", False),
    },
    "material": {"title": ("Título", False)},
    "material_request": {"detail": ("Detalhe do pedido", True)},
}


def _current(kind: str, item: Any) -> dict[str, str]:
    if kind == "notice":
        data = json.loads(item.details)
        return {key: str(data.get(key) or "") for key in EDITABLE["notice"]}
    return {key: str(getattr(item, key, "") or "") for key in EDITABLE.get(kind, {})}


@router.get("/item/{kind}/{item_id}")
async def detail(kind: HubKind, item_id: uuid.UUID, db: DatabaseDep) -> dict[str, Any]:
    async def read(session: AsyncSession) -> dict[str, Any]:
        item = await session.get(_model(kind), item_id)
        if item is None:
            raise HTTPException(404, "Conteúdo não encontrado.")
        hub = await read_hub(session)
        rules = (await read_settings(session)).spam
        review = await session.get(ModerationReview, (kind, item_id))
        row = _row(kind, item)
        built = (
            await _enrich(
                session, kind, [row], {item_id: review} if review else {}, hub, rules
            )
        )[0]
        reports = [
            {
                "reason": r.reason,
                "message": r.message,
                "created_at": r.created_at,
            }
            for r in (
                await session.scalars(
                    select(Report)
                    .where(
                        Report.target_type == kind,
                        Report.target_id == item_id,
                        Report.status == "pending",
                    )
                    .order_by(Report.created_at.desc())
                )
            )
        ]
        current = _current(kind, item)
        return {
            "item": built,
            "reports": reports,
            "edit": {
                name: {"label": label, "multiline": multiline, "value": current[name]}
                for name, (label, multiline) in EDITABLE.get(kind, {}).items()
            },
        }

    return await db.read(read)


# O corpo do guia aceita o mesmo tamanho do envio; os outros campos são bem menores.
_LONG_TEXT, _SHORT_TEXT = 20_000, 6_000
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=_LONG_TEXT)]


class EditBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fields: dict[str, Text] = Field(min_length=1, max_length=8)
    note: Annotated[str, StringConstraints(max_length=300)] | None = None


def _apply(kind: str, item: Any, fields: dict[str, str]) -> list[str]:
    allowed = EDITABLE.get(kind, {})
    unknown = set(fields) - set(allowed)
    if unknown:
        raise HTTPException(422, "Este campo não pode ser editado aqui.")
    for name, value in fields.items():
        if len(value) > _SHORT_TEXT and (kind, name) != ("tutorial", "body"):
            raise HTTPException(
                422, f"{allowed[name][0]}: use até {_SHORT_TEXT} caracteres."
            )
    changed: list[str] = []
    if kind == "notice":
        data = json.loads(item.details)
        for name, value in fields.items():
            if (data.get(name) or "") != value:
                data[name] = value or None
                changed.append(name)
        if changed:
            # Um aviso fora do formato derrubaria a lista pública inteira.
            try:
                item.details = Details.model_validate(data).model_dump_json()
            except ValidationError:
                raise HTTPException(
                    422,
                    "A descrição precisa ter de 2 a 180 caracteres, e os outros campos até 50.",
                ) from None
        return changed
    for name, value in fields.items():
        if name in {"title", "body", "summary"} and not value:
            raise HTTPException(422, "Este campo não pode ficar vazio.")
        stored = value or (
            None
            if name in {"password", "tips", "assessment_notes", "comment", "detail"}
            else ""
        )
        if (getattr(item, name) or "") != (stored or ""):
            setattr(item, name, stored)
            changed.append(name)
    if kind == "group" and changed:
        # A mesma regra do envio: só link da plataforma escolhida, e senha só no Aprender 3.
        try:
            link = GroupLink(
                platform=item.platform, url=item.url, password=item.password
            )
        except ValidationError:
            raise HTTPException(
                422, "O link precisa ser da plataforma do grupo."
            ) from None
        item.url, item.password = link.url, link.password
    return changed


@router.put("/item/{kind}/{item_id}")
async def edit(
    kind: HubKind, item_id: uuid.UUID, body: EditBody, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    """O administrador corrige o texto (ex.: tira um dado pessoal) e o item fica conferido como editado."""

    async def write(session: AsyncSession) -> list[str]:
        item = await session.get(_model(kind), item_id)
        if item is None:
            raise HTTPException(404, "Conteúdo não encontrado.")
        changed = _apply(kind, item, body.fields)
        if not changed:
            raise HTTPException(422, "Nada mudou no texto.")
        await session.flush()
        row = _row(kind, item)
        await _mark(session, kind, item_id, "edited", _content_hash(row))
        await log(
            session,
            "hub.edit",
            kind,
            item_id,
            f"campos: {', '.join(changed)}" + (f"; {body.note}" if body.note else ""),
            actor=request.state.admin,
        )
        return changed

    return {"changed": await db.write(write)}


async def _mark(
    session: AsyncSession, kind: str, item_id: uuid.UUID, state: str, content_hash: str
) -> None:
    review = await session.get(ModerationReview, (kind, item_id))
    now = datetime.now(UTC)
    if review is None:
        session.add(
            ModerationReview(
                kind=kind,
                target_id=item_id,
                state=state,
                content_hash=content_hash,
                reviewed_at=now,
            )
        )
    else:
        review.state = state
        review.content_hash = content_hash
        review.reviewed_at = now


class Ids(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[uuid.UUID] = Field(min_length=1, max_length=100)


@router.post("/{kind}/approve")
async def approve(
    kind: HubKind, body: Ids, request: Request, db: DatabaseDep
) -> dict[str, int]:
    """Marca como conferido e aprovado. O item continua no ar; só sai da lista de novos."""

    async def write(session: AsyncSession) -> int:
        unique_ids = list(dict.fromkeys(body.ids))
        model = _model(kind)
        found = {
            item.id: item
            for item in await session.scalars(
                select(model).where(model.id.in_(unique_ids))
            )
        }
        existing_reviews = {
            rev.target_id: rev
            for rev in await session.scalars(
                select(ModerationReview).where(
                    ModerationReview.kind == kind,
                    ModerationReview.target_id.in_(found.keys()),
                )
            )
        }
        done = 0
        now = datetime.now(UTC)
        for item_id in unique_ids:
            item = found.get(item_id)
            if item is None:
                continue
            row = _row(kind, item)
            digest = _content_hash(row)
            if (rev := existing_reviews.get(item_id)) is not None:
                rev.state = "approved"
                rev.content_hash = digest
                rev.reviewed_at = now
            else:
                session.add(
                    ModerationReview(
                        kind=kind,
                        target_id=item_id,
                        state="approved",
                        content_hash=digest,
                        reviewed_at=now,
                    )
                )
            done += 1
        if done:
            await log(
                session,
                "hub.approve",
                kind,
                body.ids[0] if done == 1 else None,
                f"{done} item(ns)",
                actor=request.state.admin,
            )
        return done

    return {"approved": await db.write(write)}


class Dismiss(Ids):
    reason: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)
    ]


@router.post("/{kind}/dismiss-reports")
async def dismiss_reports(
    kind: HubKind, body: Dismiss, request: Request, db: DatabaseDep
) -> dict[str, int]:
    """Denúncia sem fundamento: encerra as abertas dos itens escolhidos, sem apagar o conteúdo."""
    from api.modules.reports.service import resolve

    async def write(session: AsyncSession) -> int:
        # mesma trava das denúncias, para não cruzar com uma resolução simultânea
        await session.execute(text("SELECT pg_advisory_xact_lock(865942119)"))
        found = list(
            await session.scalars(
                select(Report).where(
                    Report.target_type == kind,
                    Report.target_id.in_(body.ids),
                    Report.status == "pending",
                )
            )
        )
        for report in found:
            await resolve(session, report.id, False)
        if found:
            await log(
                session,
                "report.reject",
                kind,
                None,
                f"{len(found)} denúncia(s) dispensada(s): {body.reason}",
                actor=request.state.admin,
            )
        return len(found)

    return {"dismissed": await db.write(write)}


@router.post("/{kind}/unapprove")
async def unapprove(
    kind: HubKind, body: Ids, request: Request, db: DatabaseDep
) -> dict[str, int]:
    """Devolve à lista de novos (para olhar de novo)."""

    async def write(session: AsyncSession) -> int:
        result = await session.execute(
            delete(ModerationReview).where(
                ModerationReview.kind == kind,
                ModerationReview.target_id.in_(body.ids),
            )
        )
        await log(
            session,
            "hub.unapprove",
            kind,
            None,
            f"{result.rowcount} item(ns)",
            actor=request.state.admin,
        )
        return result.rowcount or 0

    return {"reopened": await db.write(write)}


# ---------------------------------------------------------------- arquivos


@router.post("/material/{material_id}/scan")
async def rescan_material(
    material_id: uuid.UUID, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    """Reanalisa o arquivo guardado com os motores de hoje (as regras podem ter melhorado desde o envio)."""
    material = await db.read(lambda session: session.get(Material, material_id))
    data = await material_storage().read(material.storage_key) if material else None
    if material is None or data is None:
        raise HTTPException(404, "Arquivo não encontrado.")
    findings: list[dict[str, str]] = []
    verdict = "limpo"
    try:
        # Fora do laço de eventos: um arquivo pesado não pode parar os outros pedidos.
        await to_thread.run_sync(
            scanner.scan_raw, data, material.mime, limiter=_SANITIZERS
        )
    except scanner.ScanRejected as error:
        verdict = "suspeito"
        findings.append(
            {"engine": error.engine, "code": error.reason_code, "detail": error.detail}
        )
    except Exception:  # noqa: BLE001
        verdict = "inconclusivo"
        findings.append(
            {
                "engine": "scanner",
                "code": "scan_error",
                "detail": "A análise não conseguiu ler o arquivo por completo.",
            }
        )
    clam = "desligado"
    from api.modules.materials import av

    if av.enabled():
        try:
            await av.scan(data)
            clam = "limpo"
        except HTTPException as error:
            if error.status_code == 422:
                clam = "ameaça"
                verdict = "suspeito"
                findings.append(
                    {
                        "engine": "clamav",
                        "code": "clamav_found",
                        "detail": "O antivírus encontrou uma ameaça.",
                    }
                )
            else:
                clam = "indisponível"
    digest = hashlib.sha256(data).hexdigest()
    stored_match = digest == material.sha256

    async def write(session: AsyncSession) -> None:
        await log(
            session,
            "hub.rescan",
            "material",
            material_id,
            verdict,
            actor=request.state.admin,
        )

    await db.write(write)
    return {
        "verdict": verdict,
        "findings": findings,
        "engines": scanner.active_engines(),
        "clamav": clam,
        "size": len(data),
        "mime": material.mime,
        "sha256": digest,
        "unchanged_since_upload": stored_match,
    }


# ---------------------------------------------------------------- configurações


class ApprovalBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    on: bool


@router.put("/approval/{kind}", dependencies=[auth.require_permission("configure")])
async def set_approval(
    kind: HubKind, body: ApprovalBody, request: Request, db: DatabaseDep
) -> dict[str, bool]:
    approval_kind = HUB_KINDS[kind][1]
    if approval_kind is None:
        raise HTTPException(422, "Este tipo não passa pela aprovação prévia.")

    async def write(session: AsyncSession) -> bool:
        current = await read_settings(session)
        data = current.model_dump()
        data["kinds"] = {**data["kinds"], approval_kind: body.on}
        updated = ModerationSettings.model_validate(data)
        await _save_moderation(session, updated)
        await log(
            session,
            "moderation.settings",
            detail=f"aprovação de {APPROVAL_KINDS[approval_kind]}: {'ligada' if body.on else 'desligada'}",
            actor=request.state.admin,
        )
        return body.on

    return {"on": await db.write(write)}


async def _save_moderation(session: AsyncSession, value: ModerationSettings) -> None:
    row = await session.get(SystemText, SETTINGS_KEY)
    if row is None:
        session.add(SystemText(key=SETTINGS_KEY, value=value.model_dump_json()))
    else:
        row.value = value.model_dump_json()


@router.get("/settings")
async def get_settings(db: DatabaseDep) -> dict[str, Any]:
    async def read(session: AsyncSession) -> dict[str, Any]:
        return {
            "hub": (await read_hub(session)).model_dump(),
            "spam": (await read_settings(session)).spam.model_dump(),
        }

    return await db.read(read)


class SettingsBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    hub: HubSettings
    spam: SpamRules


@router.put("/settings", dependencies=[auth.require_permission("configure")])
async def put_settings(
    body: SettingsBody, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    async def write(session: AsyncSession) -> None:
        row = await session.get(SystemText, HUB_KEY)
        if row is None:
            session.add(SystemText(key=HUB_KEY, value=body.hub.model_dump_json()))
        else:
            row.value = body.hub.model_dump_json()
        current = await read_settings(session)
        data = current.model_dump()
        data["spam"] = body.spam.model_dump()
        await _save_moderation(session, ModerationSettings.model_validate(data))
        await log(
            session,
            "community.settings",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return await get_settings(db)


class TestText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str, StringConstraints(max_length=5000)]
    spam: SpamRules | None = None


@router.post("/spam/test")
async def test_spam(body: TestText, db: DatabaseDep) -> dict[str, Any]:
    """Cola um texto e vê a nota do filtro, com as regras do formulário (ainda sem salvar)."""
    rules = body.spam or (await db.read(read_settings)).spam
    verdict = analyze(rules, body.text)
    action = "passa"
    if rules.mode != "off":
        # Domínio bloqueado é recusado em qualquer modo ligado, como no envio de verdade.
        if verdict.blocked or (
            rules.mode == "block" and verdict.score >= rules.block_score
        ):
            action = "seria recusado"
        elif rules.mode in {"hold", "block"} and verdict.score >= rules.hold_score:
            action = "ficaria na fila de aprovação"
        elif verdict.score >= SUSPECT_SCORE:
            action = "passa, mas aparece como suspeito no painel"
    else:
        action = "o filtro está desligado"
    return {**verdict.model_dump(), "level": verdict.level, "action": action}


# ---------------------------------------------------------------- limites de criação


@router.get("/quotas")
async def get_quotas(db: DatabaseDep) -> dict[str, Any]:
    quotas = await db.read(community_limits.read_quotas)
    limits = await db.read(community_limits.read_limits)
    rows = []
    for key, (group, default) in sorted(community_limits.QUOTA_REGISTRY.items()):
        if group not in community_limits.QUOTA_LABELS:
            continue
        override = quotas.overrides.get(key)
        rows.append(
            {
                "key": key,
                "group": group,
                "label": community_limits.QUOTA_LABELS[group],
                "default_hour": default,
                "default_day": community_limits.default_day(default),
                "hour": override.hour if override else default,
                "day": override.day
                if override
                else community_limits.default_day(default),
                "custom": override is not None,
            }
        )
    return {
        "quotas": rows,
        "multiplier": limits.network_quota_multiplier,
        "burst_per_minute": quotas.burst_per_minute,
    }


class QuotasBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    overrides: dict[str, community_limits.QuotaOverride]
    burst_per_minute: int = Field(default=20, ge=0, le=500)


@router.put("/quotas", dependencies=[auth.require_permission("configure")])
async def put_quotas(
    body: QuotasBody, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    unknown = set(body.overrides) - set(community_limits.QUOTA_REGISTRY)
    if unknown:
        raise HTTPException(422, "Limite desconhecido.")

    async def write(session: AsyncSession) -> None:
        value = community_limits.PublishQuotas(
            overrides=body.overrides, burst_per_minute=body.burst_per_minute
        )
        row = await session.get(SystemText, community_limits.QUOTAS_KEY)
        if row is None:
            session.add(
                SystemText(
                    key=community_limits.QUOTAS_KEY, value=value.model_dump_json()
                )
            )
        else:
            row.value = value.model_dump_json()
        await log(
            session,
            "community.quotas",
            detail=value.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    community_limits.forget_cached_quotas()
    return await get_quotas(db)


# ---------------------------------------------------------------- zerar tudo (só local)

RESET_PHRASE = "ZERAR COMUNIDADE"
_RESET_MODELS = [
    ("Avaliações de docentes", ProfessorReview),
    ("Dúvidas e posts", ForumPost),
    ("Respostas do fórum", ForumReply),
    ("Materiais das matérias", Material),
    ("Pedidos de material", MaterialRequest),
    ("Achados e perdidos", LostItem),
    ("Grupos das turmas", ClassroomGroup),
    ("Guias da UnB", Tutorial),
    ("Denúncias", Report),
    ("Envios aguardando aprovação", PendingSubmission),
    ("Recusas da análise de arquivos", MaterialRejection),
    ("Conferências do painel", ModerationReview),
    ("Marcas de dados de demonstração", DemoRecord),
]


def _local_only() -> None:
    reason = _unavailable()
    if reason:
        raise HTTPException(
            404,
            "Zerar a comunidade só existe em desenvolvimento local, para nunca apagar dados reais por engano.",
        )


@router.get("/reset", dependencies=[auth.require_permission("owner")])
async def reset_preview(db: DatabaseDep) -> dict[str, Any]:
    available = _unavailable() is None

    async def read(session: AsyncSession) -> list[dict[str, Any]]:
        return [
            {
                "label": label,
                "count": int(
                    await session.scalar(select(func.count()).select_from(model)) or 0
                ),
            }
            for label, model in _RESET_MODELS
        ]

    return {
        "available": available,
        "phrase": RESET_PHRASE,
        "tables": await db.read(read),
        "environment": settings.environment,
    }


class ResetBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: str
    # Código atual do autenticador: pedido a cada vez, mesmo com o MFA recente.
    code: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=6, max_length=8)
    ]


@router.post("/reset", dependencies=[auth.require_permission("owner")])
async def reset(body: ResetBody, request: Request, db: DatabaseDep) -> dict[str, Any]:
    """Apaga TODO o conteúdo da comunidade (e só ele): catálogos, turmas reais e contas ficam."""
    _local_only()
    if body.confirm != RESET_PHRASE:
        raise HTTPException(422, f"Digite {RESET_PHRASE} para confirmar.")

    async def write(session: AsyncSession) -> dict[str, int]:
        account = await session.get(
            AdminAccount, request.state.admin.id, with_for_update=True
        )
        counter = (
            totp_counter(account.totp_secret, body.code, account.last_totp_counter)
            if account and account.totp_secret
            else None
        )
        if counter is None:
            raise HTTPException(401, "Código do autenticador incorreto ou já usado.")
        account.last_totp_counter = counter
        removed: dict[str, int] = {}
        demo_classrooms = [
            record_id
            for kind, record_id in (
                await session.execute(select(DemoRecord.kind, DemoRecord.record_id))
            ).all()
            if kind == "classroom"
        ]
        for row in (await session.scalars(select(PendingSubmission))).all():
            await discard(session, row)
        material_ids = list((await session.scalars(select(Material.id))).all())
        for material_id in material_ids:
            await delete_material(session, material_id)
        for label, model in _RESET_MODELS:
            result = await session.execute(delete(model))
            removed[label] = (
                len(material_ids) if model is Material else int(result.rowcount or 0)
            )
        await session.execute(
            delete(SharedStatistics).where(SharedStatistics.sharer_key == "demo")
        )
        if demo_classrooms:
            from api.db.models import Classroom

            await session.execute(
                delete(Classroom).where(Classroom.id.in_(demo_classrooms))
            )
        await log(
            session,
            "community.reset",
            detail="conteúdo da comunidade zerado (ambiente local)",
            actor=request.state.admin,
        )
        return removed

    return {"removed": await db.write(write)}
