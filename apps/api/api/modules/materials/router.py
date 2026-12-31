from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import (
    APIRouter,
    Form,
    HTTPException,
    Path,
    Query,
    Response,
    UploadFile,
)
from pydantic import BaseModel, ConfigDict, StringConstraints

from api.anonymous import AuthorDep, OptionalAuthorDep
from api.cache import NoStore
from api.errors import SIGAA_ERRORS
from api.flags import flag_value, require_enabled
from api.inline import inline
from api.modules.community.permissions import CommunityWriteDep
from api.modules.community.review_queue import Held, held_response
from api.modules.materials.requests import (
    RequestInput,
    RequestItem,
    RequestService,
    SubjectRequests,
)
from api.modules.materials.service import (
    MAX_FILE_BYTES,
    MaterialItem,
    MaterialKind,
    MaterialServiceDep,
    MaterialUpload,
    SubjectMaterials,
    SubjectWithMaterials,
)
from api.rate_limit import publish_quota
from api.schemas import SearchText

router = APIRouter()
RequestServiceDep = Annotated[RequestService, inline(RequestService)]

Code = Annotated[str, Path(pattern=r"^[A-Za-z0-9]{3,16}$")]
_NOT_FOUND = {
    **SIGAA_ERRORS,
    404: {"description": "Matéria ou material não encontrado."},
}
_CHUNK = 1024 * 1024


# Consulta e download públicos; envio e exclusão exigem login.
@router.get(
    "",
    response_model=list[SubjectWithMaterials],
    summary="Matérias com material compartilhado",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore],
)
async def list_subjects(
    service: MaterialServiceDep,
    q: Annotated[SearchText | None, Query(description="Código ou nome.")] = None,
) -> list[SubjectWithMaterials]:
    return await service.subjects(q)


@router.get(
    "/requests",
    response_model=list[RequestItem],
    summary="Pedidos de material de todas as matérias",
    responses=SIGAA_ERRORS,
    dependencies=[NoStore, require_enabled("material_requests")],
)
async def all_requests(
    author: OptionalAuthorDep,
    service: RequestServiceDep,
    status: Annotated[Literal["open", "fulfilled"], Query()] = "open",
    q: Annotated[SearchText | None, Query(description="Código ou nome.")] = None,
) -> list[RequestItem]:
    return await service.everyone(author, status, q)


@router.get(
    "/{code}",
    response_model=SubjectMaterials,
    summary="Materiais de uma matéria, com os limites e o uso",
    responses=_NOT_FOUND,
    dependencies=[NoStore],
)
async def list_materials(
    author: OptionalAuthorDep,
    service: MaterialServiceDep,
    code: Code,
) -> SubjectMaterials:
    return await service.list(code.upper(), author)


@router.get(
    "/{code}/requests",
    response_model=SubjectRequests,
    summary="Pedidos de material de uma matéria",
    responses=_NOT_FOUND,
    dependencies=[NoStore, require_enabled("material_requests")],
)
async def list_requests(
    author: OptionalAuthorDep, service: RequestServiceDep, code: Code
) -> SubjectRequests:
    return await service.list(code.upper(), author)


@router.post(
    "/{code}/requests",
    response_model=RequestItem,
    status_code=201,
    summary="Pedir um material da matéria, anonimamente",
    description="Só escolhas de uma lista (tipo, semestre e docente): não há texto livre.",
    responses={
        **_NOT_FOUND,
        409: {"description": "Limite de pedidos ou pedido repetido."},
    },
    dependencies=[
        require_enabled("materials"),
        require_enabled("material_requests"),
        publish_quota("material_requests", 20),
    ],
)
async def create_request(
    author: AuthorDep,
    connection: CommunityWriteDep,
    service: RequestServiceDep,
    response: Response,
    code: Code,
    body: RequestInput,
) -> RequestItem:
    item = await service.create(code.upper(), author, body)
    response.headers["X-Created-Id"] = str(item.id)
    return item


@router.delete(
    "/{code}/requests/{request_id}",
    status_code=204,
    summary="Fechar um pedido que o próprio aluno abriu",
    responses=_NOT_FOUND,
    dependencies=[require_enabled("material_requests")],
)
async def close_request(
    author: AuthorDep,
    connection: CommunityWriteDep,
    service: RequestServiceDep,
    code: Code,
    request_id: UUID,
) -> None:
    await service.close(code.upper(), request_id, author)


@router.post(
    "/{code}",
    response_model=MaterialItem,
    status_code=201,
    summary="Enviar um material para a matéria, anonimamente",
    description="PDF, imagem, DOCX, PPTX, XLSX ou texto (.txt) de até 20 MB. O tipo é conferido pelo conteúdo e o arquivo é regravado sem metadados (autor, GPS, aparelho); documentos com macros ou vínculos externos são recusados.",
    responses={
        **_NOT_FOUND,
        409: {"description": "Limite atingido ou arquivo repetido."},
        413: {"description": "Arquivo grande demais."},
        415: {"description": "Tipo de arquivo não aceito."},
    },
    dependencies=[require_enabled("materials"), publish_quota("materials", 60)],
)
async def upload_material(
    requests_on: Annotated[bool, flag_value("material_requests")],
    author: AuthorDep,
    connection: CommunityWriteDep,
    service: MaterialServiceDep,
    response: Response,
    code: Code,
    file: UploadFile,
    title: Annotated[
        str,
        Form(),
        StringConstraints(strip_whitespace=True, min_length=3, max_length=80),
    ],
    kind: Annotated[MaterialKind, Form()],
    semester: Annotated[str, Form(pattern=r"^[0-9]{4}\.[0-9]$")],
    classroom_number: Annotated[str | None, Form(pattern=r"^[0-9A-Za-z]{1,4}$")] = None,
    request_id: Annotated[UUID | None, Form()] = None,
) -> MaterialItem:
    if request_id and not requests_on:
        raise HTTPException(
            503, "Os pedidos de material estão desligados pela moderação."
        )
    # Lê aos poucos e para logo acima do limite, sem guardar um arquivo enorme na memória.
    data = bytearray()
    while chunk := await file.read(_CHUNK):
        data += chunk
        if len(data) > MAX_FILE_BYTES:
            raise HTTPException(413, "Arquivo maior que 20 MB.")
    item = await service.upload(
        code.upper(),
        author,
        MaterialUpload(
            title=title,
            kind=kind,
            semester=semester,
            classroom_number=classroom_number,
            request_id=str(request_id) if request_id else None,
        ),
        file.filename or "material",
        bytes(data),
    )
    if isinstance(item, Held):
        return held_response(item)
    response.headers["X-Created-Id"] = str(item.id)
    return item


@router.get(
    "/{code}/{material_id}",
    response_class=Response,
    summary="Baixar um material",
    responses={
        **_NOT_FOUND,
        200: {
            "content": {
                "application/octet-stream": {
                    "schema": {"type": "string", "format": "binary"}
                }
            }
        },
    },
)
async def download_material(
    service: MaterialServiceDep, code: Code, material_id: UUID
) -> Response:
    material, data = await service.download(code.upper(), material_id)
    return Response(
        content=data,
        media_type=material.mime,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(material.filename)}",
            # O navegador nunca trata o arquivo como outra coisa nem roda nada dele.
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, max-age=3600",
        },
    )


class MaterialUpdateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=80)
    ]
    kind: MaterialKind
    semester: Annotated[str, StringConstraints(pattern=r"^[0-9]{4}\.[0-9]$")]
    classroom_number: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9A-Za-z]{1,4}$")
        ]
        | None
    ) = None


@router.patch(
    "/{code}/{material_id}",
    response_model=MaterialItem,
    summary="Editar título, tipo, semestre ou turma de um material enviado pelo próprio aluno",
    responses=_NOT_FOUND,
    dependencies=[require_enabled("materials"), publish_quota("materials", 60)],
)
async def update_material(
    author: AuthorDep,
    connection: CommunityWriteDep,
    service: MaterialServiceDep,
    code: Code,
    material_id: UUID,
    body: MaterialUpdateInput,
) -> MaterialItem:
    result = await service.update(
        code.upper(),
        material_id,
        author,
        MaterialUpload(
            title=body.title,
            kind=body.kind,
            semester=body.semester,
            classroom_number=body.classroom_number,
        ),
    )
    if isinstance(result, Held):
        return held_response(result, created=False)
    return result


@router.delete(
    "/{code}/{material_id}",
    status_code=204,
    summary="Apagar um material que o próprio aluno enviou",
    responses=_NOT_FOUND,
)
async def delete_material(
    author: AuthorDep,
    connection: CommunityWriteDep,
    service: MaterialServiceDep,
    code: Code,
    material_id: UUID,
) -> None:
    await service.delete(code.upper(), material_id, author)
