import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sigaa_client import (
    AuthenticationFailed,
    ClassroomNotFound,
    DocumentUnavailable,
    GradesUnavailable,
    InternshipNotFound,
    LinkChoiceRequired,
    MaterialNotFound,
    MissingProfilePhoto,
    NewsNotFound,
    RestaurantStatementProcessing,
    SigaaError,
    SigaaSearchError,
    lookup_key,
)
from sqlalchemy.exc import DBAPIError
from unb_browser import UnbBrowserError

from api.cookies import clear_cookies
from api.db.units import UnitNotFound
from api.logger import error_fields, event
from api.modules.community.personal_data import PersonalDataFound
from api.resilience import CircuitOpenError

Handler = Callable[[Request, Exception], Awaitable[JSONResponse]]


def _reason(item: dict[str, Any], explain: bool) -> str:
    """No painel, a regra escrita no próprio código; para o aluno, um texto fixo que não repete o que ele enviou."""
    cause = item.get("ctx", {}).get("error")
    if explain and item["type"] == "value_error" and cause is not None:
        return str(cause)
    return "Entrada inválida."


async def _invalid_input(
    request: Request, error: RequestValidationError
) -> JSONResponse:
    explain = "/admin/api/" in request.url.path
    return JSONResponse(
        {
            "detail": [
                {
                    "loc": item["loc"],
                    "type": item["type"],
                    "msg": _reason(item, explain),
                }
                for item in error.errors()
            ]
        },
        status_code=422,
    )


async def _personal_data(_: Request, error: PersonalDataFound) -> JSONResponse:
    # O app usa `personal_data` para avisar o que foi encontrado, sem devolver o dado.
    return JSONResponse(
        {"detail": error.detail, "personal_data": error.found.model_dump()},
        status_code=422,
    )


async def _database(_: Request, error: Exception) -> JSONResponse:
    """Valor que a validação deixou passar e o banco não representa (caractere nulo, número fora do
    alcance) é entrada inválida; qualquer outra falha do banco continua sendo erro interno."""
    assert isinstance(error, DBAPIError)
    code = getattr(error.orig, "sqlstate", None) or ""
    if not code.startswith("22"):
        raise error
    event("database.value_rejected", level=logging.WARNING, reason=code)
    return JSONResponse({"detail": "Valor inválido."}, status_code=422)


def _error(status_code: int, detail: str | None = None) -> Handler:
    """Responde com `detail` fixo, ou com a mensagem da própria exceção."""

    async def handle(_: Request, error: Exception) -> JSONResponse:
        if status_code >= 500:
            event("origin.failed", level=logging.WARNING, **error_fields(error))
        return JSONResponse({"detail": detail or str(error)}, status_code=status_code)

    return handle


async def _authentication_failed(_: Request, __: Exception) -> JSONResponse:
    # A senha não vale mais: a sessão guardada nos cookies também não.
    response = JSONResponse({"detail": "Invalid credentials"}, status_code=401)
    clear_cookies(response)
    return response


async def _link_gone(_: Request, __: Exception) -> JSONResponse:
    # o vínculo escolhido deixou de existir: só entrando de novo para escolher outro
    response = JSONResponse({"detail": "Entre de novo para escolher o vínculo."}, 401)
    clear_cookies(response)
    return response


# O texto do SIGAA pode trazer dado do aluno: no log vai só o motivo, desta lista fechada.
_DOCUMENT_REASONS = (
    ("vinculo ativo", "document_enrollment_restriction"),
    ("vinculo inativo", "document_enrollment_restriction"),
    ("nao esta matriculad", "document_not_enrolled"),
    ("sem matricula", "document_not_enrolled"),
    ("pendencia", "document_pending_requirements"),
    ("temporariamente indisponivel", "document_temporarily_unavailable"),
    ("processamento das matriculas", "document_enrollment_processing"),
)


def _document_reason(error: Exception) -> str:
    if isinstance(error, MissingProfilePhoto):
        return "missing_profile_photo"
    message = lookup_key(str(error))
    return next(
        (reason for text, reason in _DOCUMENT_REASONS if text in message),
        "document_unavailable",
    )


async def _document_unavailable(_: Request, error: Exception) -> JSONResponse:
    missing_photo = isinstance(error, MissingProfilePhoto)
    event(
        "document.unavailable",
        level=logging.INFO,
        error_type=type(error).__name__,
        reason=_document_reason(error),
    )
    detail = (
        "Não foi possível emitir a carteirinha pois você não possui foto de perfil."
        if missing_photo
        else f"Não foi possível emitir o documento: {error}"
    )
    return JSONResponse({"detail": detail}, status_code=422)


# O Starlette escolhe o handler pela classe mais específica da exceção. Sessão do
# SIGAA que morre mesmo após o relogin é falha da origem (502), não do login.
EXCEPTION_HANDLERS: dict[type[Exception], Handler] = {
    RequestValidationError: _invalid_input,
    PersonalDataFound: _personal_data,
    AuthenticationFailed: _authentication_failed,
    ClassroomNotFound: _error(404, "Classroom not found"),
    NewsNotFound: _error(404, "News not found"),
    MaterialNotFound: _error(404, "Arquivo não encontrado."),
    InternshipNotFound: _error(404, "Internship not found"),
    SigaaSearchError: _error(422),
    UnitNotFound: _error(422),
    DocumentUnavailable: _document_unavailable,
    # 409: não é queda da origem, e o navegador não repete o pedido sozinho.
    GradesUnavailable: _error(
        409,
        "O SIGAA está processando as matrículas. As menções voltam quando ele terminar.",
    ),
    RestaurantStatementProcessing: _error(
        409,
        "O extrato do RU fica indisponível enquanto o SIGAA processa as matrículas.",
    ),
    SigaaError: _error(502, "SIGAA is unavailable"),
    LinkChoiceRequired: _link_gone,
    httpx.HTTPError: _error(502, "SIGAA is unavailable"),
    # Origem em pausa depois de falhar várias vezes: para quem pediu, ela está fora do ar.
    CircuitOpenError: _error(502, "SIGAA is unavailable"),
    DBAPIError: _database,
    UnbBrowserError: _error(502, "UnB website is unavailable"),
}

# Respostas documentadas pelas rotas autenticadas no SIGAA.
SIGAA_ERRORS = {
    401: {"description": "Credenciais ausentes ou inválidas."},
    502: {"description": "SIGAA indisponível."},
}
