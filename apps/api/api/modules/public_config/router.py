import hashlib
from typing import Annotated, Literal

from fastapi import APIRouter, Header, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession
from unb_browser import SemesterCalendar

from api.academic_calendar import CALENDAR_KEY, collected_calendar, read_custom_calendar
from api.account_menu import (
    KEY as ACCOUNT_MENU_KEY,
)
from api.account_menu import (
    InstallCard,
    PublicAccountGroup,
    public_menu,
    read_account_menu,
)
from api.app_entry import KEY as APP_ENTRY_KEY
from api.app_entry import AppEntry, read_entry
from api.cache import NoStore
from api.campus_transport import CampusTransport, read_transport
from api.cookies import ACCESS_COOKIE_NAME, PROFILE_COOKIE_NAME, REFRESH_COOKIE_NAME
from api.db.main import DatabaseDep
from api.db.models import (
    ClassroomGroup,
    ForumPost,
    ForumReply,
    LostItem,
    Material,
    ProfessorReview,
    SharedStatistics,
    SystemFlag,
    SystemText,
    Tutorial,
)
from api.db.texts import preload_texts
from api.flags import (
    _MENU_ORDER_KEY,
    TEXTS,
    UNB_EXTRA_LINKS,
    UNB_LINKS,
    flags,
    menu_and_flags,
    menu_order,
    texts,
)
from api.metrics import observe_client_event
from api.public_cache import public_json
from api.rate_limit import publish_quota
from api.recap_config import KEY as RECAP_KEY
from api.recap_config import RecapConfig, read_recap
from api.resilience import SingleFlight
from api.restaurant_config import KEY as RESTAURANT_KEY
from api.restaurant_config import RestaurantConfig, read_restaurant
from api.semester_alert import KEY as SEMESTER_ALERT_KEY
from api.semester_alert import SemesterAlertConfig, read_alert
from api.sharing_policy import KEY as SHARING_POLICY_KEY
from api.sharing_policy import StatisticsSharingPolicy, read_sharing_policy
from api.system_banner import BANNER_KEY, PublicBanner, public_banner
from api.unb_channels import KEY as CHANNELS_KEY
from api.unb_channels import OfficialChannel, read_channels
from api.update_popups import (
    KEY as POPUPS_KEY,
)
from api.update_popups import (
    PublicUpdates,
    UpdatePopupsConfig,
    read_updates,
)
from api.update_popups import (
    read_config as read_popups,
)
from api.whats_new import (
    KEY as WHATS_NEW_KEY,
)
from api.whats_new import PublicWhatsNew, public, read_config, refresh_in_background

_CONFIG_TEXT_KEYS = (
    *TEXTS,
    _MENU_ORDER_KEY,
    CALENDAR_KEY,
    ACCOUNT_MENU_KEY,
    APP_ENTRY_KEY,
    RECAP_KEY,
    RESTAURANT_KEY,
    SEMESTER_ALERT_KEY,
    SHARING_POLICY_KEY,
    BANNER_KEY,
    CHANNELS_KEY,
    POPUPS_KEY,
    WHATS_NEW_KEY,
)

router = APIRouter()


class TechnicalMetric(BaseModel):
    model_config = ConfigDict(extra="forbid")
    event: Literal["login_session_lost"]


@router.post(
    "/metrics",
    status_code=204,
    dependencies=[NoStore, publish_quota("client_metrics", 60)],
)
async def receive_metric(
    request: Request,
    body: TechnicalMetric,
    db: DatabaseDep,
    consent: Annotated[Literal["1"] | None, Header(alias="X-Followw-Metrics")] = None,
) -> None:
    if any(
        name in request.cookies
        for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, PROFILE_COOKIE_NAME)
    ):
        raise HTTPException(400, "Envie métricas sem cookies acadêmicos.")
    if consent == "1" and (await db.read(flags))["telemetry"]:
        observe_client_event(body.event)


class AppLinks(BaseModel):
    automatricula: str | None
    monitor: str | None
    monitor_github: str | None = None


class UnbLinkOption(BaseModel):
    label: str
    url: str


class AppConfig(BaseModel):
    """O que o app mostra: cartões do Mais, bandeiras públicas, calendário estendido e alerta."""

    menu: dict[str, bool]
    menu_order: dict[str, list[str]] = Field(default_factory=dict)
    links: AppLinks
    flags: dict[str, bool]
    calendar: dict[str, SemesterCalendar]
    alert: SemesterAlertConfig
    sharing_policy: StatisticsSharingPolicy = Field(
        default_factory=StatisticsSharingPolicy
    )
    banner: PublicBanner | None = None
    whats_new: PublicWhatsNew | None = None
    update_popups: UpdatePopupsConfig = Field(default_factory=UpdatePopupsConfig)
    unb_links: dict[str, str] = Field(default_factory=dict)
    unb_link_options: dict[str, list[UnbLinkOption]] = Field(default_factory=dict)
    unb_channels: list[OfficialChannel] = Field(default_factory=list)
    campus_transport: CampusTransport | None = None
    entry: AppEntry = Field(default_factory=AppEntry)
    recap: RecapConfig = Field(default_factory=RecapConfig)
    restaurant: RestaurantConfig = Field(default_factory=RestaurantConfig)
    # os grupos da Conta no Perfil, só com o que está à mostra
    account: list[PublicAccountGroup] = Field(default_factory=list)
    # o lugar, no Perfil, do convite para instalar o app
    install_card: InstallCard = Field(default_factory=lambda: "top")


async def _whats_new(session: AsyncSession) -> PublicWhatsNew | None:
    config = await read_config(session)
    refresh_in_background(config)
    return public(config)


_UPDATES_FLIGHT = SingleFlight()


@router.get(
    "/updates",
    response_model=PublicUpdates,
    summary="O que mudou de público: oferta nova e grupos e materiais recentes por matéria",
)
async def get_updates(db: DatabaseDep, response: Response) -> PublicUpdates:
    response.headers["Cache-Control"] = "public, max-age=300"
    return await _UPDATES_FLIGHT.run("updates", lambda: db.read(read_updates))


@router.get(
    "",
    response_model=AppConfig,
    summary="Configuração pública do app (cartões do Mais, bandeiras, calendário e alerta)",
)
async def get_config(request: Request, db: DatabaseDep) -> Response:
    async def read(session: AsyncSession) -> AppConfig:
        await preload_texts(session, _CONFIG_TEXT_KEYS)
        links = await texts(session)
        resolved_menu, resolved_flags = await menu_and_flags(session)
        account = await read_account_menu(session)
        # ferramenta ligada sem link aparece como "em breve"
        return AppConfig(
            menu=resolved_menu,
            menu_order=await menu_order(session),
            links=AppLinks(
                automatricula=links["automatricula_url"] or None,
                monitor=links["monitor_url"] or None,
                monitor_github=links["monitor_github_url"] or None,
            ),
            flags=resolved_flags,
            calendar={
                key: SemesterCalendar.model_validate(value)
                for key, value in (await read_custom_calendar(session)).items()
            },
            alert=await read_alert(session),
            sharing_policy=await read_sharing_policy(session),
            banner=await public_banner(session),
            whats_new=await _whats_new(session),
            update_popups=await read_popups(session),
            unb_links={key: links[key] for key in UNB_LINKS},
            unb_link_options={
                card_key: [
                    *(
                        [UnbLinkOption(label=primary_label, url=links[card_key])]
                        if links.get(card_key)
                        else []
                    ),
                    *(
                        UnbLinkOption(label=alt_label, url=links[alt_key])
                        for alt_key, alt_label, _ in extras
                        if links.get(alt_key)
                    ),
                ]
                for card_key, (primary_label, extras) in UNB_EXTRA_LINKS.items()
            },
            unb_channels=await read_channels(session)
            if resolved_menu["unb_canais"]
            else [],
            campus_transport=read_transport(),
            entry=await read_entry(session),
            recap=await read_recap(session),
            restaurant=await read_restaurant(session),
            account=public_menu(account),
            install_card=account.install_card,
        )

    return await public_json(request, "config", lambda: db.read(read))


# Cada parte da nuvem tem sua versão: o app só relê a que mudou.
_PARTS = {
    "reviews": (ProfessorReview,),
    "groups": (ClassroomGroup,),
    "materials": (Material,),
    "forum": (ForumPost, ForumReply),
    "tutorials": (Tutorial,),
    "statistics": (SharedStatistics,),
    "lost_items": (LostItem,),
    "config": (SystemFlag, SystemText),
}


_VERSION_QUERY = union_all(
    *[
        select(
            literal(name).label("part"),
            literal(index).label("slot"),
            func.count().label("total"),
            func.max(model.updated_at).label("changed"),
        ).select_from(model)
        for name, models in _PARTS.items()
        for index, model in enumerate(models)
    ]
)


class ContentVersion(BaseModel):
    """Uma impressão curta por parte do conteúdo (quantidade e última mudança)."""

    parts: dict[str, str]


@router.get(
    "/version",
    response_model=ContentVersion,
    summary="Versão do conteúdo da comunidade, para o app saber o que mudou",
)
async def get_version(request: Request, db: DatabaseDep) -> Response:
    async def read(session: AsyncSession) -> ContentVersion:
        buckets: dict[str, dict[int, str]] = {name: {} for name in _PARTS}
        for name, slot, count, changed in (await session.execute(_VERSION_QUERY)).all():
            buckets[name][slot] = f"{count}:{changed}"
        parts = {
            name: hashlib.sha256(
                "|".join(buckets[name][i] for i in range(len(models))).encode()
            ).hexdigest()[:12]
            for name, models in _PARTS.items()
        }
        calendar = collected_calendar()
        if calendar:
            import json

            parts["config"] = hashlib.sha256(
                (parts["config"] + json.dumps(calendar, sort_keys=True)).encode()
            ).hexdigest()[:12]
        if transport := read_transport():
            parts["config"] = hashlib.sha256(
                (parts["config"] + transport.checked_at.isoformat()).encode()
            ).hexdigest()[:12]
        return ContentVersion(parts=parts)

    return await public_json(request, "version", lambda: db.read(read))
