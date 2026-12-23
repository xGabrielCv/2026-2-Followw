"""Defesas de toda requisição: cabeçalhos de segurança, origem das escritas e tamanho do corpo."""

from urllib.parse import urlsplit

from anyio import CapacityLimiter, WouldBlock
from starlette._utils import get_route_path
from starlette.exceptions import HTTPException
from starlette.formparsers import MultiPartParser
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from api.cookies import clear_cookies
from api.core.config import settings

_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
# Material: 20 MB de arquivo mais o envelope do multipart. O resto é JSON pequeno.
_MAX_UPLOAD = 21 * 1024 * 1024
_MAX_BODY = 256 * 1024
# O corpo já tem limite; evita que o parser grave conteúdo ainda não cifrado no diretório temporário.
MultiPartParser.spool_max_size = _MAX_UPLOAD
_UPLOADS = CapacityLimiter(4)
_HEADERS = {
    b"x-content-type-options": b"nosniff",
    b"referrer-policy": b"no-referrer",
    b"x-frame-options": b"DENY",
    b"cross-origin-resource-policy": b"same-site",
    b"cross-origin-opener-policy": b"same-origin",
    b"permissions-policy": b"camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=()",
}
_HSTS = (b"strict-transport-security", b"max-age=31536000; includeSubDomains")


def _allowed_origin(origin: str, host: str | None, scheme: str) -> bool:
    try:
        parsed = urlsplit(origin)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path
            or parsed.query
            or parsed.fragment
        ):
            return False
        _ = parsed.port
    except ValueError:
        return False
    if origin in settings.cors_origins:
        return True
    if host and parsed.netloc == host and parsed.scheme == scheme:
        return True
    # Em desenvolvimento, o front no localhost chama a API por proxy.
    return settings.environment != "production" and parsed.hostname in (
        "localhost",
        "127.0.0.1",
    )


class SecurityMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        method = scope["method"]
        upload_slot = False
        if method in _UNSAFE:
            # Contra CSRF além do SameSite: escrita só vem do próprio app.
            origin = headers.get(b"origin", b"").decode("latin-1")
            host = headers.get(b"host", b"").decode("latin-1") or None
            fetch_site = headers.get(b"sec-fetch-site", b"").decode("latin-1").lower()
            if (
                origin
                and origin != "null"
                and not _allowed_origin(origin, host, scope["scheme"])
            ):
                await JSONResponse({"detail": "Origem recusada."}, 403)(
                    scope, receive, send
                )
                return
            if origin == "null" or (
                not origin and fetch_site in {"cross-site", "same-site"}
            ):
                await JSONResponse({"detail": "Origem recusada."}, 403)(
                    scope, receive, send
                )
                return
            length = headers.get(b"content-length")
            content_type = headers.get(b"content-type", b"").lower()
            route_path = get_route_path(scope).rstrip("/")
            is_material_upload = (
                method == "POST"
                and (
                    route_path.startswith("/materials/")
                    or route_path == "/lost-items/photos"
                )
                and content_type.startswith(b"multipart/")
            )
            limit = _MAX_UPLOAD if is_material_upload else _MAX_BODY
            if length is not None and (not length.isdigit() or int(length) > limit):
                await JSONResponse({"detail": "Corpo grande demais."}, 413)(
                    scope, receive, send
                )
                return
            receive = _capped(receive, limit)
            if is_material_upload:
                try:
                    _UPLOADS.acquire_nowait()
                    upload_slot = True
                except WouldBlock:
                    await JSONResponse(
                        {"detail": "Envios ocupados. Tente novamente em instantes."},
                        503,
                        headers={"Retry-After": "5", "Cache-Control": "no-store"},
                    )(scope, receive, send)
                    return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                if scope.get("state", {}).get("clear_academic_cookies"):
                    expired = Response()
                    clear_cookies(expired)
                    message["headers"] = [
                        *message.get("headers", []),
                        *[
                            (key, value)
                            for key, value in expired.raw_headers
                            if key == b"set-cookie"
                        ],
                    ]
                if message["status"] >= 400:
                    message["headers"] = [
                        (key, value)
                        for key, value in message.get("headers", [])
                        if key.lower() != b"cache-control"
                    ] + [(b"cache-control", b"no-store")]
                present = {key.lower() for key, _ in message.get("headers", [])}
                extra = [(k, v) for k, v in _HEADERS.items() if k not in present]
                if settings.environment == "production":
                    extra.append(_HSTS)
                message["headers"] = [*message.get("headers", []), *extra]
            await send(message)

        try:
            await self.app(scope, receive, send_with_headers)
        finally:
            if upload_slot:
                _UPLOADS.release()


class BodyTooLarge(HTTPException):
    def __init__(self):
        super().__init__(413, "Corpo grande demais.")


def _capped(receive: Receive, limit: int) -> Receive:
    """Confere os bytes efetivos, mesmo com Content-Length ausente ou incorreto."""
    total = 0

    async def wrapped() -> Message:
        nonlocal total
        message = await receive()
        if message["type"] == "http.request":
            total += len(message.get("body", b""))
            if total > limit:
                raise BodyTooLarge
        return message

    return wrapped
