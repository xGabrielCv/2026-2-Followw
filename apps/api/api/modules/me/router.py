from fastapi import APIRouter, Request, Response
from pydantic import BaseModel
from sigaa_client import RestaurantCredentials, RestaurantStatement

from api import academic_calendar
from api.account import Account, AccountDep
from api.cache import CacheControl, NoStore
from api.db.main import DatabaseDep
from api.errors import SIGAA_ERRORS
from api.flags import require_enabled
from api.modules.me.profile import ProfileServiceDep, UserProfile
from api.modules.me.sharing import SharingInput, SharingStatus, set_sharing
from api.sealed import ClientKeyDep, seal
from api.sigaa import SigaaClientDep, SigaaConnection, SigaaConnectionDep

router = APIRouter()
_DOCUMENT_ERRORS = {
    **SIGAA_ERRORS,
    422: {"description": "O SIGAA recusou emitir o documento (ex.: perfil sem foto)."},
}
_SEALED_RESPONSES = {
    **_DOCUMENT_ERRORS,
    400: {"description": "Falta a chave pública do navegador."},
    200: {
        "content": {
            "application/octet-stream": {
                "schema": {"type": "string", "format": "binary"}
            }
        }
    },
}
_SEALED = (
    "Exige o cabeçalho X-Document-Key (chave pública ECDH P-256 em base64). "
    "O documento volta cifrado em AES-256-GCM e nada é guardado no servidor."
)


@router.get(
    "",
    response_model=UserProfile,
    summary="Consultar o perfil do usuário autenticado",
    description="O perfil fica num cookie cifrado do navegador e é renovado no SIGAA a cada 24 h (ou com no-cache); o servidor não o grava.",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore],
)
async def get_me(service: ProfileServiceDep) -> UserProfile:
    return await service.get_profile()


class InstitutionalEvaluationStatus(BaseModel):
    available: bool


@router.get(
    "/institutional-evaluation",
    summary="Verificar se há avaliação institucional aberta e pendente",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore],
)
async def get_institutional_evaluation(
    client: SigaaClientDep,
) -> InstitutionalEvaluationStatus:
    available = await client.institutional_evaluations.has_pending(
        academic_calendar.today()
    )
    return InstitutionalEvaluationStatus(available=available)


@router.get(
    "/ru-statement",
    response_model=RestaurantStatement,
    summary="Consultar extrato, saldo e grupo do RU",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore],
)
async def get_statement(
    request: Request, connection: SigaaConnectionDep
) -> RestaurantStatement:
    if not CacheControl.parse(request.headers.get("Cache-Control")).no_cache:
        client = await connection.client()
        return await client.restaurant.get_restaurant_statement()

    fresh = SigaaConnection(connection.credentials, lock_session=True)
    try:
        client = await fresh.client()
        return await client.restaurant.get_restaurant_statement()
    finally:
        await fresh.aclose(logout=True)


@router.get(
    "/ru-token",
    response_model=RestaurantCredentials,
    summary="Consultar o token da carteirinha estudantil",
    description="Lê o QR code da carteirinha no SIGAA a cada acesso, sem persistência. Retorna token e valid_until; a validade informa mês/ano e o scraper representa o mês pelo dia 1.",
    responses=_DOCUMENT_ERRORS,
    dependencies=[NoStore],
)
async def get_token(client: SigaaClientDep) -> RestaurantCredentials:
    return await client.restaurant.get_restaurant_credentials()


@router.post(
    "/student-card",
    response_class=Response,
    summary="Baixar a carteirinha estudantil em PDF",
    description=_SEALED,
    responses=_SEALED_RESPONSES,
    dependencies=[NoStore, require_enabled("doc_student_card")],
)
async def get_student_card(
    key: ClientKeyDep, client: SigaaClientDep, response: Response
) -> Response:
    pdf = await client.documents.get_student_card_pdf()
    return seal(pdf, "student-card", key, response)


@router.post(
    "/transcript",
    response_class=Response,
    summary="Baixar o histórico acadêmico em PDF",
    description=_SEALED,
    responses=_SEALED_RESPONSES,
    dependencies=[NoStore, require_enabled("doc_transcript")],
)
async def get_transcript(
    key: ClientKeyDep, client: SigaaClientDep, response: Response
) -> Response:
    pdf = await client.documents.get_transcript_pdf()
    return seal(pdf, "transcript", key, response)


@router.post(
    "/enrollment-certificate",
    response_class=Response,
    summary="Emitir o atestado de matrícula para impressão",
    description=_SEALED,
    responses=_SEALED_RESPONSES,
    dependencies=[NoStore, require_enabled("doc_enrollment")],
)
async def get_enrollment_certificate(
    key: ClientKeyDep, connection: SigaaConnectionDep, response: Response
) -> Response:
    client = await connection.client()
    html = await client.documents.get_enrollment_certificate_html(
        await Account(connection).enrollment()
    )
    return seal(bytearray(html, "utf-8"), "enrollment-certificate", key, response)


@router.post(
    "/grades",
    response_class=Response,
    summary="Emitir o relatório de notas para impressão",
    description=_SEALED,
    responses=_SEALED_RESPONSES,
    dependencies=[NoStore, require_enabled("doc_grades")],
)
async def get_grades_report(
    key: ClientKeyDep, connection: SigaaConnectionDep, response: Response
) -> Response:
    client = await connection.client()
    html = await client.documents.get_grades_html(
        await Account(connection).enrollment()
    )
    return seal(bytearray(html, "utf-8"), "grades", key, response)


@router.post(
    "/transcript/completed-subjects",
    summary="Consultar componentes aproveitados no histórico",
    responses=_DOCUMENT_ERRORS,
    dependencies=[NoStore],
)
async def get_completed_subjects(connection: SigaaConnectionDep) -> list[str]:
    account = Account(connection)
    client = await connection.client()
    return sorted(
        await client.documents.get_completed_subjects(await account.enrollment())
    )


@router.put(
    "/statistics-sharing",
    response_model=SharingStatus,
    summary="Compartilhar (ou não) as estatísticas das turmas do aluno",
    description="Libera nos índices públicos as estatísticas das turmas encerradas do aluno. A escolha fica no navegador; o servidor só guarda que a turma tem estatística liberada, com uma chave anônima por turma. Índices que faltam são buscados nesta requisição, sem filas persistentes (pending em falhas temporárias).",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore],
)
async def put_statistics_sharing(
    body: SharingInput,
    account: AccountDep,
    db: DatabaseDep,
) -> SharingStatus:
    return await set_sharing(
        account, db, body.shared, body.keys, include_closing=bool(body.include_closing)
    )
