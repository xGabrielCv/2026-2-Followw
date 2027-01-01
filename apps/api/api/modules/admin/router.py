from pathlib import Path
from time import perf_counter
from typing import Annotated, Any, Literal
from urllib.parse import quote, urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import text

from api import deploy_watch, link_health, metrics, network_guard
from api.cache import NoStore
from api.db.context import set_context
from api.db.main import DatabaseDep
from api.db.models import SystemText
from api.flags import MENU_GROUPS
from api.flags import flags as read_all_flags
from api.modules.admin import auth, network, protections
from api.modules.admin.account_menu import router as account_menu_router
from api.modules.admin.accounts import AdminAccountsDep
from api.modules.admin.audit import AuditQuery, AuditServiceDep, LogPage
from api.modules.admin.auth import AdminDep
from api.modules.admin.community_hub import router as community_hub_router
from api.modules.admin.entry import router as entry_router
from api.modules.admin.health import pool_status, resilience_status
from api.modules.admin.notifications import router as notifications_router
from api.modules.admin.permissions import PERMISSIONS, Role
from api.modules.admin.recap import router as recap_router
from api.modules.admin.remote import guard_remote_admin
from api.modules.admin.remote import router as remote_router
from api.modules.admin.restaurant import router as restaurant_router
from api.modules.admin.service import (
    AdminServiceDep,
    Breakdown,
    ContentType,
    Overview,
    Page,
    Series,
    TutorialEdit,
    log,
)
from api.modules.admin.vinculos import router as vinculos_router
from api.schemas import PanelSearch
from api.unb_channels import Channels, OfficialChannel

# Fora do OpenAPI: o app nunca conhece estas rotas.


async def admin_scope() -> None:
    """Tudo em /admin roda no escopo administrativo do banco (RLS das tabelas de administração)."""
    set_context(scope="admin")


router = APIRouter(
    include_in_schema=False,
    dependencies=[Depends(admin_scope), Depends(guard_remote_admin)],
)
public = APIRouter(dependencies=[NoStore], include_in_schema=False)
api = APIRouter(dependencies=[AdminDep, NoStore], include_in_schema=False)
_PAGE = Path(__file__).with_name("dashboard.html")
# frame-ancestors 'self', e não 'none': no Safari o PDF aberto em `blob:` herda a política da página.
_SECURITY_HEADERS = {
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; frame-src blob:; object-src blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
}


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: Annotated[str, StringConstraints(max_length=64)]
    password: Annotated[str, StringConstraints(max_length=256)]


class FlagInput(BaseModel):
    enabled: bool


class DeleteInput(BaseModel):
    reason: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None
    ) = None


class TutorialEditInput(TutorialEdit):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=5, max_length=120)
    ]
    summary: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=10, max_length=240)
    ]
    body: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=40, max_length=20000)
    ]
    category: Annotated[str, StringConstraints(pattern=r"^[a-z_]{3,24}$")]


@router.get("", response_class=HTMLResponse)
async def dashboard() -> HTMLResponse:
    # A página não tem dado nenhum: tudo vem das rotas, depois do login.
    return HTMLResponse(_PAGE.read_text(encoding="utf-8"), headers=_SECURITY_HEADERS)


@router.get("/assets/{filename}")
async def dashboard_asset(
    filename: Literal[
        "dashboard.css",
        "dashboard.js",
        "dashboard-core.js",
        "dashboard-auth.js",
        "dashboard-accounts.js",
        "dashboard-support.js",
        "dashboard-statistics.js",
        "dashboard-operations.js",
        "dashboard-audit.js",
        "dashboard-audit-names.js",
        "dashboard-limits.js",
        "dashboard-moderation.js",
        "dashboard-sync.js",
        "dashboard-curricula.js",
        "dashboard-seat-monitor.js",
        "dashboard-remote.js",
        "dashboard-entry.js",
        "dashboard-logs.js",
        "dashboard-demo.js",
        "dashboard-alert.js",
        "dashboard-ui.js",
        "dashboard-help.js",
        "dashboard-calendar.js",
        "dashboard-approvals.js",
        "dashboard-files.js",
        "dashboard-network.js",
        "dashboard-whats-new.js",
        "dashboard-update-popups.js",
        "dashboard-wrapped.js",
        "dashboard-recap.js",
        "dashboard-account-menu.js",
        "dashboard-vinculos.js",
        "dashboard-restaurant.js",
        "dashboard-search.js",
        "dashboard-links.js",
        "dashboard-deploy.js",
        "dashboard-notify.js",
        "dashboard-community.js",
        "dashboard-community-rules.js",
    ],
) -> Response:
    return Response(
        _PAGE.with_name(filename).read_text(encoding="utf-8"),
        media_type="text/css" if filename.endswith(".css") else "text/javascript",
        headers=_SECURITY_HEADERS,
    )


@public.get("/session")
async def session(request: Request, accounts: AdminAccountsDep) -> dict[str, Any]:
    result = await accounts.status(request)
    try:
        actor = await auth.require_admin(request, accounts.db)
        user = {
            "id": str(actor.id),
            "username": actor.username,
            "role": actor.role,
            "permissions": sorted(PERMISSIONS[actor.role]),
        }
    except HTTPException:
        user = None
    return {**result, "user": user}


@public.post("/login")
async def login(
    request: Request, response: Response, body: Login, accounts: AdminAccountsDep
) -> dict:
    return await accounts.login(request, response, body.username, body.password)


class Setup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: Annotated[
        str, StringConstraints(pattern=r"^[A-Za-z][A-Za-z0-9._-]{2,63}$")
    ]
    password: Annotated[str, StringConstraints(min_length=12, max_length=256)]


@public.post("/setup")
async def setup(
    request: Request, response: Response, body: Setup, accounts: AdminAccountsDep
) -> dict:
    return await accounts.setup(request, response, body.username, body.password)


@public.post("/logout", status_code=204)
async def logout(
    request: Request, response: Response, accounts: AdminAccountsDep
) -> None:
    await accounts.logout(request, response)


class Factor(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, pattern=r"^(?:[0-9]{6}|[a-f0-9]{64})$"
        ),
    ]


@public.get("/mfa/enroll")
async def enrollment(request: Request, accounts: AdminAccountsDep) -> dict:
    return await accounts.enrollment(request)


@public.post("/mfa/confirm")
async def confirm_mfa(
    request: Request, response: Response, body: Factor, accounts: AdminAccountsDep
) -> dict:
    return await accounts.verify(request, response, body.code, enroll=True)


@public.post("/mfa/verify")
async def verify_mfa(
    request: Request, response: Response, body: Factor, accounts: AdminAccountsDep
) -> dict:
    return await accounts.verify(request, response, body.code)


@api.get(
    "/overview",
    dependencies=[auth.require_permission("operations")],
    response_model=Overview,
)
async def overview(service: AdminServiceDep) -> Overview:
    return await service.overview()


@api.get(
    "/series",
    dependencies=[auth.require_permission("operations")],
    response_model=Series,
)
async def series(
    service: AdminServiceDep, days: Annotated[int, Query(ge=7, le=365)] = 30
) -> Series:
    return await service.series(days)


@api.get(
    "/breakdown",
    dependencies=[auth.require_permission("operations")],
    response_model=Breakdown,
)
async def breakdown(service: AdminServiceDep) -> Breakdown:
    return await service.breakdown()


@api.get(
    "/content/{kind}",
    dependencies=[auth.require_permission("moderate")],
    response_model=Page,
)
async def content(
    service: AdminServiceDep,
    kind: ContentType,
    q: Annotated[PanelSearch | None, Query()] = None,
    status: Annotated[str | None, Query(pattern=r"^[a-z_]{3,16}$")] = None,
    subject: Annotated[str | None, Query(pattern=r"^[A-Za-z0-9]{3,16}$")] = None,
    days: Annotated[int | None, Query(ge=1, le=3650)] = None,
    page: Annotated[int, Query(ge=1, le=100000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    order: Literal["newest", "oldest"] = "newest",
) -> Page:
    return await service.content(
        kind,
        q=q,
        status=status,
        subject=subject,
        days=days,
        page=page,
        page_size=page_size,
        order=order,
    )


@api.get("/content-counts", dependencies=[auth.require_permission("moderate")])
async def content_counts(service: AdminServiceDep) -> dict[str, int]:
    return await service.content_counts()


class BatchDelete(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[UUID] = Field(min_length=1, max_length=100)
    reason: Annotated[str, StringConstraints(max_length=300)] | None = None


@api.post(
    "/content/{kind}/batch-delete",
    dependencies=[auth.require_permission("moderate")],
)
async def delete_many(
    service: AdminServiceDep, kind: ContentType, body: BatchDelete
) -> dict[str, int]:
    return {"deleted": await service.delete_many(kind, body.ids, body.reason)}


@api.get(
    "/content/notice/{content_id}/photos/{position}",
    dependencies=[auth.require_permission("moderate")],
)
async def notice_photo(
    service: AdminServiceDep, content_id: UUID, position: int
) -> dict[str, str]:
    return {"png": await service.notice_photo(content_id, position)}


@api.get(
    "/content/{kind}/{content_id}", dependencies=[auth.require_permission("moderate")]
)
async def detail(
    service: AdminServiceDep, kind: ContentType, content_id: UUID
) -> dict[str, Any]:
    return await service.detail(kind, content_id)


@api.delete(
    "/content/{kind}/{content_id}",
    dependencies=[auth.require_permission("moderate")],
    status_code=204,
)
async def delete_content(
    service: AdminServiceDep,
    kind: ContentType,
    content_id: UUID,
    body: DeleteInput | None = None,
) -> None:
    await service.delete(kind, content_id, body.reason if body else None)


@api.get(
    "/materials/{material_id}/file", dependencies=[auth.require_permission("moderate")]
)
async def material_file(service: AdminServiceDep, material_id: UUID) -> Response:
    material, data = await service.material_file(material_id)
    return Response(
        data,
        media_type=material.mime,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(material.filename)}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox",
            "Cache-Control": "no-store",
        },
    )


@api.put(
    "/tutorials/{tutorial_id}",
    dependencies=[auth.require_permission("moderate")],
    status_code=204,
)
async def edit_tutorial(
    service: AdminServiceDep, tutorial_id: UUID, body: TutorialEditInput
) -> None:
    await service.edit_tutorial(tutorial_id, body)


@api.get("/flags", dependencies=[auth.require_permission("operations")])
async def read_flags(db: DatabaseDep) -> dict[str, bool]:
    return await db.read(read_all_flags)


@api.get(
    "/wrapped-preview/{name}", dependencies=[auth.require_permission("operations")]
)
async def wrapped_preview(
    name: Literal[
        "busy_day", "busy_month", "streak", "timeline", "campus_days", "hours"
    ],
) -> FileResponse:
    """Imagem de exemplo de uma carta extra do Wrapped, feita com dados de mentira."""
    return FileResponse(
        Path(__file__).with_name("wrapped-previews") / f"{name}.jpg",
        media_type="image/jpeg",
    )


@api.put("/flags/{key}", dependencies=[auth.require_permission("configure")])
async def set_flag(
    service: AdminServiceDep,
    key: Annotated[str, Field(pattern=r"^[a-z_]{3,32}$")],
    body: FlagInput,
) -> dict[str, bool]:
    return await service.set_flag(key, body.enabled)


class MenuInput(BaseModel):
    visible: bool


class MenuOrderInput(BaseModel):
    group: str = Field(max_length=32)
    keys: list[str] = Field(max_length=max(map(len, MENU_GROUPS.values())))


class MenuLayoutInput(BaseModel):
    groups: dict[str, list[str]]
    visible: dict[str, bool] | None = None


@api.get("/unb-channels", dependencies=[auth.require_permission("configure")])
async def official_channels(service: AdminServiceDep) -> list[OfficialChannel]:
    return await service.official_channels()


@api.put(
    "/unb-channels",
    dependencies=[auth.require_permission("configure")],
    status_code=204,
)
async def save_official_channels(service: AdminServiceDep, body: Channels) -> None:
    await service.set_official_channels(body)


@api.put(
    "/menu-order", dependencies=[auth.require_permission("configure")], status_code=204
)
async def reorder_menu(
    request: Request, service: AdminServiceDep, body: MenuOrderInput
) -> None:
    await service.reorder_menu(body.group, body.keys, actor=request.state.admin)


@api.put(
    "/menu-layout", dependencies=[auth.require_permission("configure")], status_code=204
)
async def save_menu_layout_route(
    request: Request, service: AdminServiceDep, body: MenuLayoutInput
) -> None:
    await service.save_menu_layout(body.groups, body.visible, actor=request.state.admin)


@api.delete(
    "/menu-layout", dependencies=[auth.require_permission("configure")], status_code=204
)
async def reset_main_menu(request: Request, service: AdminServiceDep) -> None:
    await service.reset_main_menu(actor=request.state.admin)


@api.delete(
    "/menu-order", dependencies=[auth.require_permission("configure")], status_code=204
)
async def reset_menu_order(request: Request, service: AdminServiceDep) -> None:
    await service.reset_menu(actor=request.state.admin)


class TextInput(BaseModel):
    # só link https (ou vazio, que esconde o botão de abrir)
    value: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, max_length=300, pattern=r"^(https://[^\s<>\"']+)?$"
        ),
    ]

    @field_validator("value")
    @classmethod
    def safe_https_destination(cls, value: str) -> str:
        if not value:
            return value
        parsed = urlsplit(value)
        if not parsed.hostname or parsed.username is not None or "\\" in value:
            raise ValueError("Envie um endereço HTTPS válido, sem credenciais.")
        return value


@api.put("/menu/{key}", dependencies=[auth.require_permission("configure")])
async def set_menu(
    service: AdminServiceDep,
    key: Annotated[str, Field(pattern=r"^[a-z_]{3,32}$")],
    body: MenuInput,
) -> dict[str, bool]:
    return await service.set_menu(key, body.visible)


@api.put("/texts/{key}", dependencies=[auth.require_permission("configure")])
async def set_text(
    service: AdminServiceDep,
    key: Annotated[str, Field(pattern=r"^[a-z0-9_]{3,64}$")],
    body: TextInput,
) -> dict[str, str]:
    return await service.set_text(key, body.value)


@api.get("/link-health", dependencies=[auth.require_permission("operations")])
async def link_health_summary(db: DatabaseDep) -> dict[str, Any]:
    enabled = (await db.read(read_all_flags)).get("link_check", True)
    return link_health.summarize(link_health.read_results(), enabled=enabled)


@api.post("/link-health/run", dependencies=[auth.require_permission("operations")])
async def link_health_run(request: Request, db: DatabaseDep) -> dict[str, Any]:
    data = await link_health.run_check(db)
    enabled = (await db.read(read_all_flags)).get("link_check", True)

    async def write(session):
        await log(
            session,
            "link_health.run",
            detail=f"total={len(data.get('items') or {})}",
            actor=request.state.admin,
        )

    await db.write(write)
    return link_health.summarize(data, enabled=enabled)


@api.get("/deploy", dependencies=[auth.require_permission("operations")])
async def deploy_overview(db: DatabaseDep) -> dict[str, Any]:
    return deploy_watch.summarize(await db.read(deploy_watch.read_config))


@api.post("/deploy/check", dependencies=[auth.require_permission("operations")])
async def deploy_check(db: DatabaseDep) -> dict[str, Any]:
    """Consulta o GitHub agora. Só lê: não publica nada."""
    return await deploy_watch.run_check(db)


@api.put("/deploy/config", dependencies=[auth.require_permission("configure")])
async def deploy_config(
    body: deploy_watch.DeployWatchConfig, request: Request, db: DatabaseDep
) -> dict[str, Any]:
    async def write(session):
        await deploy_watch.save_config(session, body)
        await log(
            session,
            "deploy_watch.change",
            detail=body.model_dump_json(),
            actor=request.state.admin,
        )

    await db.write(write)
    return await deploy_watch.run_check(db)


@api.get(
    "/maintenance/preview",
    dependencies=[auth.require_permission("operations")],
)
async def maintenance_preview(service: AdminServiceDep) -> dict[str, int]:
    return await service.maintenance_preview()


@api.post("/maintenance", dependencies=[auth.require_permission("maintenance")])
async def maintenance(service: AdminServiceDep) -> dict[str, int]:
    return await service.maintenance()


@api.get(
    "/log",
    dependencies=[auth.require_permission("audit")],
    response_model=LogPage,
)
async def admin_log(
    service: AuditServiceDep, filters: Annotated[AuditQuery, Query()]
) -> LogPage:
    return await service.list(filters)


class AccountCreate(Setup):
    role: Role


class AccountChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Role | None = None
    enabled: bool | None = None


class StrongFactor(Factor):
    password: Annotated[str, StringConstraints(min_length=12, max_length=256)]


class PasswordChange(StrongFactor):
    new_password: Annotated[str, StringConstraints(min_length=12, max_length=256)]


@api.get("/accounts", dependencies=[auth.require_permission("accounts")])
async def accounts_list(accounts: AdminAccountsDep) -> list[dict]:
    return await accounts.list()


@api.post(
    "/accounts", dependencies=[auth.require_permission("accounts")], status_code=201
)
async def account_create(
    request: Request, body: AccountCreate, accounts: AdminAccountsDep
) -> dict:
    return await accounts.create(
        request.state.admin, body.username, body.password, body.role
    )


@api.patch("/accounts/{account_id}", dependencies=[auth.require_permission("accounts")])
async def account_change(
    request: Request, account_id: UUID, body: AccountChange, accounts: AdminAccountsDep
) -> dict:
    return await accounts.change(
        request.state.admin, account_id, enabled=body.enabled, role=body.role
    )


@api.delete(
    "/accounts/{account_id}",
    dependencies=[auth.require_permission("accounts")],
    status_code=204,
)
async def account_remove(
    request: Request, account_id: UUID, accounts: AdminAccountsDep
) -> None:
    await accounts.change(request.state.admin, account_id, enabled=False)


@api.post(
    "/accounts/{account_id}/revoke",
    dependencies=[auth.require_permission("accounts")],
    status_code=204,
)
async def revoke_sessions(
    request: Request, account_id: UUID, accounts: AdminAccountsDep
) -> None:
    await accounts.revoke(request.state.admin, account_id)


@api.post("/accounts/{account_id}/mfa/reset")
async def reset_mfa(
    request: Request,
    response: Response,
    account_id: UUID,
    body: StrongFactor,
    accounts: AdminAccountsDep,
) -> dict:
    return await accounts.reset_mfa(
        request.state.admin, account_id, body.password, body.code, request, response
    )


@api.post(
    "/ownership/{account_id}",
    dependencies=[auth.require_permission("owner")],
    status_code=204,
)
async def transfer_owner(
    request: Request, account_id: UUID, body: StrongFactor, accounts: AdminAccountsDep
) -> None:
    await accounts.transfer(request.state.admin, account_id, body.password, body.code)


@api.post("/self/mfa-check")
async def reverify_own_mfa(
    request: Request, response: Response, body: Factor, accounts: AdminAccountsDep
) -> dict:
    return await accounts.reverify_mfa(request.state.admin, response, body.code)


@api.get("/self/sessions")
async def own_sessions(request: Request, accounts: AdminAccountsDep) -> list[dict]:
    return await accounts.list_own_sessions(request.state.admin)


@api.delete("/self/sessions/{session_id}", status_code=204)
async def revoke_own_session(
    request: Request,
    response: Response,
    session_id: UUID,
    accounts: AdminAccountsDep,
) -> None:
    await accounts.revoke_own_session(request.state.admin, session_id, response)


@api.post("/self/password")
async def change_own_password(
    request: Request,
    response: Response,
    body: PasswordChange,
    accounts: AdminAccountsDep,
) -> dict:
    return await accounts.change_own_password(
        request.state.admin,
        body.password,
        body.new_password,
        body.code,
        response,
    )


@api.post("/self/recovery-codes")
async def own_recovery(
    request: Request, body: StrongFactor, accounts: AdminAccountsDep
) -> dict:
    return await accounts.own_recovery_codes(
        request.state.admin, body.password, body.code
    )


@api.post("/self/revoke", status_code=204)
async def revoke_self(
    request: Request, response: Response, accounts: AdminAccountsDep
) -> None:
    await accounts.revoke_self(request.state.admin, response)


@api.get("/health", dependencies=[auth.require_permission("operations")])
async def health(accounts: AdminAccountsDep) -> dict:
    from api.modules.materials import av, scanner

    started = perf_counter()
    await accounts.db.read(lambda session: session.scalar(text("SELECT 1")))
    ranges, updated = await accounts.db.read(
        lambda session: network._saved_ranges(session, network_guard.BRAZIL_KEY)
    )
    rules = await accounts.db.read(
        lambda session: session.get(SystemText, network_guard.SETTINGS_KEY)
    )
    brazil_only = network_guard.read_settings_value(
        rules.value if rules else None
    ).brazil_only
    return {
        "protections": protections.report(brazil_only, ranges.size, updated),
        "postgresql": {
            "state": "healthy",
            "latency_ms": round((perf_counter() - started) * 1000, 2),
        },
        "metrics": metrics.snapshot(),
        "origins": resilience_status(),
        "pool": pool_status(),
        "materials_security": {
            "engines": scanner.active_engines(),
            "clamav": await av.health(),
        },
        "backups": {"state": "operator_managed", "last_verified": None},
    }


@api.post(
    "/metrics/reset", dependencies=[auth.require_permission("owner")], status_code=204
)
async def reset_metrics(service: AdminServiceDep) -> None:
    await service.record("admin.operational_metrics_reset")
    metrics.reset()


@api.get("/database", dependencies=[auth.require_permission("owner")])
async def database_status() -> dict:
    from api.core.config import settings

    return {"enabled": settings.cloudbeaver_enabled, "url": "/api/admin/database/"}


from api.modules.admin.approvals import router as approvals_router
from api.modules.admin.calendar_alert import router as calendar_alert_router
from api.modules.admin.curricula import router as curricula_router
from api.modules.admin.database_gateway import router as database_router
from api.modules.admin.database_socket import router as database_socket_router
from api.modules.admin.demo import router as demo_router
from api.modules.admin.limits import router as limits_router
from api.modules.admin.logs import router as logs_router
from api.modules.admin.moderation import router as moderation_router
from api.modules.admin.network import router as network_router
from api.modules.admin.operations import router as operations_router
from api.modules.admin.statistics import router as statistics_router
from api.modules.admin.sync import router as sync_router
from api.modules.admin.update_popups import router as update_popups_router
from api.modules.admin.whats_new import router as whats_new_router
from api.modules.seat_monitor.admin import router as seat_admin_router
from api.modules.support.staff import router as tickets_router

api.include_router(tickets_router, prefix="/tickets")
api.include_router(recap_router, prefix="/recap")
api.include_router(account_menu_router, prefix="/account-menu")
api.include_router(vinculos_router, prefix="/vinculos")
api.include_router(restaurant_router, prefix="/restaurant")
api.include_router(statistics_router, prefix="/statistics")
api.include_router(operations_router, prefix="/operations")
api.include_router(moderation_router)
api.include_router(approvals_router)
api.include_router(limits_router, prefix="/limits")
api.include_router(network_router, prefix="/network")
api.include_router(calendar_alert_router)
api.include_router(whats_new_router)
api.include_router(update_popups_router)
api.include_router(sync_router, prefix="/sync")
api.include_router(curricula_router, prefix="/curricula")
api.include_router(seat_admin_router, prefix="/seat-monitor")
api.include_router(logs_router, prefix="/logs")
api.include_router(demo_router, prefix="/demo")
api.include_router(remote_router, prefix="/remote-access")
api.include_router(entry_router, prefix="/app-entry")
api.include_router(notifications_router, prefix="/notifications")
api.include_router(community_hub_router, prefix="/community")
router.include_router(public, prefix="/api")
router.include_router(api, prefix="/api")
router.include_router(database_router, prefix="/database")
router.include_router(database_socket_router, prefix="/database")
