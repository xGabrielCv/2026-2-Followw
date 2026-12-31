import json
import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager, suppress
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import httpx
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from api.metrics import begin_request, end_request, observe_origin, observe_request

_context: ContextVar[dict | None] = ContextVar("log_context", default=None)
_log = logging.getLogger("followw")
_log.setLevel(logging.INFO)
# O runtime pode ter um handler raiz; a saída JSON já é emitida pelo nosso.
_log.propagate = False
if not _log.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    _log.addHandler(_handler)

# Só metadados operacionais; nunca objetos, payloads, URLs ou textos de exceções.
_FIELDS = {
    "request_id",
    "method",
    "route",
    "status_code",
    "duration_ms",
    "error_type",
    "origin_status_code",
    "origin_method",
    "reason",
    "task",
    "attempt",
    "step_count",
    "job_count",
    "failed_count",
    "skipped_count",
    "skipped_subjects",
    "course_count",
    "reused_session",
    "error_file",
    "error_function",
    "error_line",
    "source",
    "trigger",
    "outcome",
}


# O gravador de eventos (modules/logs) se registra aqui; sem ele o logger só escreve no fluxo.
_sink: Callable[[int, str, dict], None] | None = None


def set_sink(sink: Callable[[int, str, dict], None] | None) -> None:
    global _sink
    _sink = sink


def _find_error[T: BaseException](error: BaseException, kind: type[T]) -> T | None:
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if isinstance(current, kind):
            return current
        current = current.__cause__
    return None


def error_fields(error: BaseException) -> dict:
    fields: dict[str, str | int] = {"error_type": type(error).__name__}
    frame = error.__traceback__
    if frame is not None:
        while frame.tb_next is not None:
            frame = frame.tb_next
        fields.update(
            error_file=Path(frame.tb_frame.f_code.co_filename).name,
            error_function=frame.tb_frame.f_code.co_name,
            error_line=frame.tb_lineno,
        )
    http_error = _find_error(error, httpx.HTTPError)
    if isinstance(http_error, httpx.HTTPStatusError):
        fields["origin_status_code"] = http_error.response.status_code
    if http_error is not None:
        # Falhas de rede também dizem se foi leitura ou escrita; sem a requisição,
        # o httpx levanta RuntimeError.
        with suppress(RuntimeError):
            fields["origin_method"] = http_error.request.method
    return fields


def event(name: str, *, level: int = logging.INFO, **fields) -> None:
    observe_origin(
        name,
        {
            key: value
            for key, value in fields.items()
            if key in {"duration_ms", "error_type"} and type(value) in (str, int, float)
        },
    )
    context = {
        key: value
        for key, value in ((_context.get() or {}) | fields).items()
        if key in _FIELDS and type(value) in (str, int, float, bool, type(None))
    }
    _log.log(
        level,
        json.dumps(
            {
                "timestamp": datetime.now(UTC).isoformat(),
                "level": logging.getLevelName(level),
                "event": name,
                **context,
            }
        ),
    )
    if _sink is not None:
        _sink(level, name, context)


@contextmanager
def operation(name: str, **fields) -> Iterator[None]:
    token = _context.set((_context.get() or {}) | fields)
    started = perf_counter()
    event(f"{name}.started")
    try:
        yield
    except BaseException as error:
        event(
            f"{name}.failed",
            level=logging.WARNING,
            **error_fields(error),
            duration_ms=round((perf_counter() - started) * 1000, 2),
        )
        raise
    else:
        event(
            f"{name}.completed", duration_ms=round((perf_counter() - started) * 1000, 2)
        )
    finally:
        _context.reset(token)


class RequestLoggingMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        token = _context.set({"request_id": uuid4().hex, "method": scope["method"]})
        started = perf_counter()
        status_code = 500

        async def logged_send(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
            await send(message)

        event("request.started")
        begin_request()
        try:
            await self.app(scope, receive, logged_send)
        except BaseException as error:
            event("request.failed", level=logging.ERROR, **error_fields(error))
            raise
        finally:
            end_request()
            # Routers incluídos no FastAPI guardam o caminho completo neste contexto.
            matched = scope.get("fastapi", {}).get("effective_route_context")
            route = getattr(matched or scope.get("route"), "path_format", None)
            observe_request(
                scope["method"], route, status_code, (perf_counter() - started) * 1000
            )
            event(
                "request.completed",
                route=route,
                status_code=status_code,
                duration_ms=round((perf_counter() - started) * 1000, 2),
            )
            _context.reset(token)
