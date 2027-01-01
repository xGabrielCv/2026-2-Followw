"""Mural da comunidade, sem contato direto entre participantes."""

from base64 import b64decode
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Form, HTTPException, Path, Query, Response, UploadFile
from pydantic import (
    BaseModel,
    ConfigDict,
    StrictBool,
    StringConstraints,
    ValidationError,
    model_validator,
)
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from api.academic_calendar import today
from api.anonymous import AuthorDep, resource_key
from api.cache import NoStore
from api.community_limits import read_limits
from api.db.main import Database, DatabaseDep
from api.db.models import LostItem, LostPhoto
from api.flags import menu, require_enabled
from api.modules.class_groups.service import Campus
from api.modules.community.permissions import CommunityWriteDep
from api.modules.community.review_queue import (
    Held,
    discard,
    discard_waiting,
    held_response,
    hold,
    hold_hours,
    pending,
)
from api.modules.lost_items.retention import deadline
from api.modules.lost_items.safety import clean_photo, private_text
from api.modules.lost_items.storage import lock_photos, trim
from api.modules.materials import av
from api.rate_limit import publish_quota

router = APIRouter()
Kind = Literal["lost", "found"]
SIZE = 24


Site = Campus | Literal["other"]
ShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=2, max_length=50)
]


class Details(BaseModel):
    other_item: ShortText | None = None
    other_color: ShortText | None = None
    other_place: ShortText | None = None
    other_handoff: ShortText | None = None
    other_campus: ShortText | None = None
    description: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=2, max_length=180)
        ]
        | None
    ) = None
    model_config = ConfigDict(extra="forbid")
    item: Literal[
        "Bolsa",
        "Caderno",
        "Calculadora",
        "Carteira",
        "Cartão",
        "Celular",
        "Chaves",
        "Carregador",
        "Documento",
        "Estojo",
        "Fones de ouvido",
        "Garrafa",
        "Guarda-chuva",
        "Livro",
        "Mochila",
        "Notebook",
        "Óculos",
        "Relógio",
        "Roupa",
        "Outro objeto",
    ]
    color: Literal[
        "Não informada",
        "Amarela",
        "Azul",
        "Branca",
        "Cinza",
        "Laranja",
        "Marrom",
        "Preta",
        "Rosa",
        "Roxa",
        "Verde",
        "Vermelha",
        "Outra",
    ]
    place: Literal[
        "Bloco de aulas",
        "Biblioteca",
        "Estacionamento",
        "Laboratório",
        "Parada de ônibus",
        "Restaurante universitário",
        "Área externa",
        "Outro local",
    ]
    handoff: Literal["portaria", "central", "other"] | None = None


class Notice(Details):
    kind: Kind
    campus: Site
    day: date


class Submission(Notice):
    confirmed: StrictBool
    privacy_confirmed: StrictBool = False

    @model_validator(mode="after")
    def check_submission(self):
        if not self.confirmed or (self.kind == "found") != (self.handoff is not None):
            raise ValueError("Confirme a orientação e o destino do objeto encontrado.")
        if self.handoff == "central" and self.campus != "darcy":
            raise ValueError("A Central fica no campus Darcy Ribeiro.")
        if not today() - timedelta(days=29) <= self.day <= today():
            raise ValueError("Escolha um dos últimos 30 dias.")
        fields = [
            (self.item == "Outro objeto", self.other_item),
            (self.color == "Outra", self.other_color),
            (self.place == "Outro local", self.other_place),
            (self.campus == "other", self.other_campus),
            (self.handoff == "other", self.other_handoff),
        ]
        if any(needed != bool(value) for needed, value in fields):
            raise ValueError("Preencha somente as opções personalizadas selecionadas.")
        texts = [value for _, value in fields if value] + (
            [self.description] if self.description else []
        )
        if texts and not self.privacy_confirmed:
            raise ValueError("Confirme que não há informações pessoais.")
        return self


class Published(Notice):
    id: UUID
    status: Literal["open", "resolved", "closed"]
    archive_on: date
    expires_on: date
    archived: bool
    photo_count: int
    photos_removed: bool
    published_on: date
    updated_on: date


class Notices(BaseModel):
    archive_days: int
    expiry_days: int
    items: list[Published]
    has_more: bool


class PhotoLimits(BaseModel):
    count: int
    total_mb: int


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["renew", "resolve", "close"]
    handoff: Literal["portaria", "central", "other"] | None = None
    other_handoff: ShortText | None = None
    privacy_confirmed: StrictBool = False

    @model_validator(mode="after")
    def validate_handoff(self):
        if self.handoff and self.action != "renew":
            raise ValueError("Corrija a entrega ao renovar o aviso.")
        if (self.handoff == "other") != bool(self.other_handoff):
            raise ValueError("Confira o local de entrega.")
        if self.other_handoff and not self.privacy_confirmed:
            raise ValueError("Confirme uma unidade sem dados pessoais.")
        return self


async def ensure_visible(session: AsyncSession) -> None:
    if not (await menu(session))["achados"]:
        raise HTTPException(404, "Mural indisponível.")


async def limits(session: AsyncSession) -> PhotoLimits:
    await ensure_visible(session)
    config = await read_limits(session)
    return PhotoLimits(count=config.lost_photos, total_mb=config.lost_total_mb)


@router.get("/limits", dependencies=[NoStore])
async def photo_limits(db: DatabaseDep) -> PhotoLimits:
    return await db.read(limits)


BRASILIA = ZoneInfo("America/Sao_Paulo")


def present(row: LostItem, count: int) -> Published:
    return Published(
        id=row.id,
        kind=row.kind,
        campus=row.campus,
        day=row.day,
        **Details.model_validate_json(row.details).model_dump(),
        status=row.status,
        archived=row.status != "open" or row.archive_on <= today(),
        archive_on=row.archive_on,
        expires_on=row.expires_on,
        photo_count=count,
        photos_removed=count < row.photo_count,
        published_on=row.created_at.astimezone(BRASILIA).date(),
        updated_on=row.updated_at.astimezone(BRASILIA).date(),
    )


@router.get("", dependencies=[NoStore])
async def list_items(
    db: DatabaseDep,
    kind: Kind | None = None,
    campus: Site | None = None,
    archived: bool = False,
    page: Annotated[int, Query(ge=1, le=10000)] = 1,
) -> Notices:
    async def read(session: AsyncSession) -> Notices:
        await ensure_visible(session)
        active = (LostItem.status == "open") & (LostItem.archive_on > today())
        query = select(LostItem).where(
            LostItem.expires_on > today(), ~active if archived else active
        )
        if kind:
            query = query.where(LostItem.kind == kind)
        if campus:
            query = query.where(LostItem.campus == campus)
        rows = list(
            await session.scalars(
                query.order_by(LostItem.updated_at.desc(), LostItem.id.desc())
                .offset((page - 1) * SIZE)
                .limit(SIZE + 1)
            )
        )
        counts = (
            dict(
                (
                    await session.execute(
                        select(LostPhoto.item_id, func.count())
                        .where(
                            LostPhoto.item_id.in_(
                                [r.id for r in rows[:SIZE] if r.photo_count]
                            )
                        )
                        .group_by(LostPhoto.item_id)
                    )
                ).all()
            )
            if any(r.photo_count for r in rows)
            else {}
        )
        config = await read_limits(session)
        return Notices(
            archive_days=config.lost_archive_days,
            expiry_days=config.lost_expiry_days,
            items=[present(row, counts.get(row.id, 0)) for row in rows[:SIZE]],
            has_more=len(rows) > SIZE,
        )

    return await db.read(read)


def custom_texts(details: Details) -> list[str | None]:
    return [
        details.description,
        details.other_item,
        details.other_color,
        details.other_place,
        details.other_handoff,
        details.other_campus,
    ]


def reject_private(values: list[str | None]) -> None:
    """Regra própria dos achados e perdidos, mais rígida e sempre ligada."""
    texts = [value for value in values if value]
    if any(private_text(value) for value in texts) or private_text(" ".join(texts)):
        raise HTTPException(
            422, "Remova nomes, dados pessoais, números de identificação e contatos."
        )


async def publish(
    session: AsyncSession,
    item_id: UUID,
    notice: Notice,
    author_key: str,
    photos: list[str],
) -> Published:
    """Grava o aviso já validado; os prazos contam a partir de agora."""
    configured = await read_limits(session)
    now = today()
    row = LostItem(
        id=item_id,
        day=notice.day,
        kind=notice.kind,
        campus=notice.campus,
        details=Details(
            **notice.model_dump(include=set(Details.model_fields))
        ).model_dump_json(),
        photo_count=len(photos),
        author_key=author_key,
        created_at=datetime.now(UTC),
        archive_on=deadline(now, configured.lost_archive_days, 3),
        expires_on=deadline(now, configured.lost_expiry_days, 6),
    )
    session.add(row)
    await session.flush()
    for position, content in enumerate(photos, 1):
        session.add(LostPhoto(item_id=item_id, position=position, content=content))
    if photos:
        await session.flush()
        await trim(session, budget=configured.lost_storage_gb * 1024**3)
    return present(row, len(photos))


async def save(
    body: Submission, author: str, db: Database, response: Response, photos: list[str]
) -> Published:
    item_id = uuid4()
    notice = Notice(**body.model_dump(include=set(Notice.model_fields)))

    async def write(session: AsyncSession) -> Published | Held:
        await lock_photos(session)
        await ensure_visible(session)
        configured = await read_limits(session)
        if len(photos) > configured.lost_photos:
            raise HTTPException(422, "Quantidade de fotos acima do limite.")
        # primeiro o dado pessoal (devolve a lista do que foi achado), depois a regra privada
        hours = await hold_hours(session, "lost_item", *custom_texts(notice))
        reject_private(custom_texts(notice))
        if hours:
            return await hold(
                session,
                "lost_item",
                notice.model_dump(mode="json") | {"photos": photos},
                hours=hours,
                item_id=item_id,
                owner_key=resource_key(author),
                size=sum(map(len, photos)),
            )
        return await publish(session, item_id, notice, resource_key(author), photos)

    result = await db.write(write)
    if isinstance(result, Held):
        return held_response(result)
    response.headers["X-Created-Id"] = str(item_id)
    return result


@router.post(
    "",
    status_code=201,
    dependencies=[
        NoStore,
        require_enabled("lost_items"),
        publish_quota("lost-items", 30),
    ],
)
async def publish_item(
    body: Submission,
    author: AuthorDep,
    permission: CommunityWriteDep,
    db: DatabaseDep,
    response: Response,
) -> Published:
    return await save(body, author, db, response, [])


@router.post(
    "/photos",
    status_code=201,
    dependencies=[
        NoStore,
        require_enabled("lost_items"),
        publish_quota("lost-items", 30),
    ],
)
async def publish_photos(
    metadata: Annotated[str, Form(max_length=4096)],
    photos: list[UploadFile],
    author: AuthorDep,
    permission: CommunityWriteDep,
    db: DatabaseDep,
    response: Response,
) -> Published:
    try:
        body = Submission.model_validate_json(metadata)
    except ValidationError:
        raise HTTPException(
            422, "Revise os campos e remova informações pessoais."
        ) from None
    if not body.privacy_confirmed:
        raise HTTPException(422, "Confirme que as fotos não identificam pessoas.")
    configured = await db.read(limits)
    if (
        not 1 <= len(photos) <= configured.count
        or sum(photo.size or 0 for photo in photos) > configured.total_mb * 1024**2
    ):
        raise HTTPException(
            413, "Fotos acima do limite. Confira a quantidade e o tamanho total."
        )
    clean = []
    for photo in photos:
        raw = await photo.read()
        sanitized = await run_in_threadpool(
            clean_photo, raw, photo.content_type, photo.filename
        )
        await av.scan(raw)
        await av.scan(b64decode(sanitized))
        clean.append(sanitized)
    return await save(body, author, db, response, clean)


@router.get(
    "/{item_id}/photos/{position}", dependencies=[NoStore], response_class=Response
)
async def photo(
    item_id: UUID, position: Annotated[int, Path(ge=1, le=4)], db: DatabaseDep
) -> Response:
    async def read(session: AsyncSession) -> str | None:
        await ensure_visible(session)
        return await session.scalar(
            select(LostPhoto.content)
            .join(LostItem)
            .where(
                LostPhoto.item_id == item_id,
                LostPhoto.position == position,
                LostItem.expires_on > today(),
            )
        )

    content = await db.read(read)
    if not content:
        raise HTTPException(404, "Foto indisponível.")
    return Response(
        b64decode(content),
        media_type="image/png",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.patch("/{item_id}", dependencies=[NoStore, publish_quota("lost-updates", 60)])
async def change_status(
    item_id: UUID,
    body: Change,
    author: AuthorDep,
    permission: CommunityWriteDep,
    db: DatabaseDep,
) -> Published:
    async def write(session: AsyncSession) -> Published | Held:
        await lock_photos(session)
        await ensure_visible(session)
        row = await session.scalar(
            select(LostItem)
            .where(
                LostItem.id == item_id,
                LostItem.author_key == resource_key(author),
                LostItem.expires_on > today(),
            )
            .with_for_update()
        )
        if row is None:
            raise HTTPException(404, "Aviso não encontrado.")
        held = None
        if body.handoff:
            if row.kind != "found" or (
                body.handoff == "central" and row.campus != "darcy"
            ):
                raise HTTPException(422, "Destino incompatível com o aviso.")
            details = Details.model_validate_json(row.details)
            details.handoff = body.handoff
            details.other_handoff = body.other_handoff
            texts = [value for value in details.model_dump().values() if value]
            hours = body.other_handoff and await hold_hours(
                session, "lost_item", body.other_handoff
            )
            if body.other_handoff:
                reject_private(texts)
            # O destino escolhido agora substitui o que ainda esperava aprovação.
            for waiting, _ in await pending(session, "lost_item", str(row.id)):
                await discard(session, waiting)
            if hours:
                # O prazo é renovado já; só o texto novo espera a aprovação.
                held = await hold(
                    session,
                    "lost_item",
                    {"handoff": body.handoff, "other_handoff": body.other_handoff},
                    hours=hours,
                    action="edit",
                    target_id=str(row.id),
                    owner_key=row.author_key,
                )
            else:
                row.details = details.model_dump_json()
        if body.action == "renew":
            row.status = "open"
            config = await read_limits(session)
            row.archive_on = deadline(today(), config.lost_archive_days, 3)
        else:
            row.status = "resolved" if body.action == "resolve" else "closed"
            row.archive_on = today()
        row.updated_at = datetime.now(UTC)
        count = await session.scalar(
            select(func.count())
            .select_from(LostPhoto)
            .where(LostPhoto.item_id == row.id)
        )
        return held or present(row, count or 0)

    result = await db.write(write)
    if isinstance(result, Held):
        return held_response(result, created=False)
    return result


@router.delete("/{item_id}", status_code=204, dependencies=[NoStore])
async def remove_item(
    item_id: UUID, author: AuthorDep, permission: CommunityWriteDep, db: DatabaseDep
) -> None:
    async def write(session: AsyncSession) -> None:
        removed = await session.scalar(
            delete(LostItem)
            .where(LostItem.id == item_id, LostItem.author_key == resource_key(author))
            .returning(LostItem.id)
        )
        if removed is None:
            raise HTTPException(404, "Aviso não encontrado.")
        await discard_waiting(session, item_id)

    await db.write(write)
