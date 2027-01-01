from typing import Annotated

from fastapi import APIRouter, Path, Query, Response
from pydantic import TypeAdapter

from api import tamburetei
from api.cache import NoStore
from api.modules.public_courses.service import (
    COURSES_PAGE_SIZE,
    CourseCurriculum,
    CoursePage,
    PasParametersCatalog,
    PublicCourse,
    PublicCourseServiceDep,
)
from api.resilience import SingleFlight, TTLCache
from api.schemas import SearchText, UnitFilter
from api.tamburetei import CourseIndicatorsCatalog, CourseIndicatorsDetail

router = APIRouter()
_CATALOG_COURSES_ADAPTER = TypeAdapter(list[PublicCourse])
_PAS_PARAMS_ADAPTER = TypeAdapter(PasParametersCatalog)
_CATALOG_ADAPTER = TypeAdapter(CourseIndicatorsCatalog)
_DETAIL_ADAPTER = TypeAdapter(CourseIndicatorsDetail)
_INDICATORS_FLIGHT = SingleFlight()
CATALOG_COURSES_CACHE = TTLCache(ttl=300, stale_ttl=3600, max_entries=4)
PAS_PARAMS_CACHE = TTLCache(ttl=300, stale_ttl=3600, max_entries=4)
INDICATORS_CATALOG_CACHE = TTLCache(ttl=300, stale_ttl=3600, max_entries=8)
COURSE_INDICATORS_CACHE = TTLCache(
    ttl=300, stale_ttl=3600, max_entries=512, max_bytes=16 * 1024 * 1024
)


@router.get(
    "",
    response_model=CoursePage,
    summary="Buscar cursos cadastrados",
    description=(
        "Lista os cursos gravados no Followw, ordenados por nome e ID local e paginados, sem autenticação; os filtros se combinam e, sem eles, vêm todos. "
        "Inclui cursos sem currículo e os criados pelo sync, cujo sigaa_id pode ser nulo. "
        "O campo id é o course_id usado na consulta de currículo; unit traz id, sigla e nome da unidade "
        "e shift preserva o turno cadastrado, como no perfil. Página além do total ou banco sem cursos retorna items vazio."
    ),
    responses={422: {"description": "Filtro inválido ou unidade inexistente."}},
    dependencies=[NoStore],
)
async def list_courses(
    service: PublicCourseServiceDep,
    q: Annotated[
        SearchText | None,
        Query(
            description="Termos do nome, de 3 a 32 caracteres; cada um precisa aparecer, ignorando acentos e maiúsculas."
        ),
    ] = None,
    unit: Annotated[
        UnitFilter | None,
        Query(description="ID ou código exato da unidade, como 673 ou FCTE."),
    ] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = COURSES_PAGE_SIZE,
) -> CoursePage:
    return await service.list_courses(q, unit, page, page_size)


@router.get(
    "/indicators",
    response_model=CourseIndicatorsCatalog,
    summary="Resumo público das notas de corte do PAS e indicadores DPO/UnB por curso",
    description=(
        "Lê apenas o snapshot local sincronizado de dados públicos (PAS Cebraspe e DPO/UnB via Tamburetei), "
        "sem consultar serviços externos na requisição nem guardar dados de alunos."
    ),
)
async def list_course_indicators(
    service: PublicCourseServiceDep,
    preliminar: Annotated[
        bool | None,
        Query(
            description="Se omitido, usa a política padrão do painel administrativo."
        ),
    ] = None,
) -> Response:
    effective_prelim = await service.resolve_preliminary(preliminar)
    key = f"catalog|{tamburetei.snapshot_version()}|{int(effective_prelim)}"

    async def render() -> bytes:
        data = await service.get_indicators_catalog(
            include_preliminary=effective_prelim
        )
        return _CATALOG_ADAPTER.dump_json(data)

    body = await INDICATORS_CATALOG_CACHE.get(
        key, lambda: _INDICATORS_FLIGHT.run(key, render)
    )
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "no-cache"},
    )


@router.get(
    "/catalog",
    response_model=list[PublicCourse],
    summary="Catálogo completo de cursos para busca unificada local",
    description="Lista leve e em cache com todos os cursos gravados no Followw (inclusive os sem métricas do DPO/PAS), sem dados pessoais.",
)
async def list_courses_catalog(service: PublicCourseServiceDep) -> Response:
    key = "courses_catalog"

    async def render() -> bytes:
        data = await service.list_catalog()
        return _CATALOG_COURSES_ADAPTER.dump_json(data)

    body = await CATALOG_COURSES_CACHE.get(
        key, lambda: _INDICATORS_FLIGHT.run(key, render)
    )
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "no-cache"},
    )


@router.get(
    "/pas-parameters",
    response_model=PasParametersCatalog,
    summary="Parâmetros oficiais do PAS (médias e desvios-padrão por subprograma/etapa)",
    description="Lê os parâmetros oficiais (Média/DP por parte e redação) extraídos dos editais/microdados do Cebraspe, sem dados pessoais.",
)
async def get_pas_parameters(service: PublicCourseServiceDep) -> Response:
    key = f"pas_params|{tamburetei.snapshot_version()}"

    async def render() -> bytes:
        data = await service.get_pas_parameters()
        return _PAS_PARAMS_ADAPTER.dump_json(data)

    body = await PAS_PARAMS_CACHE.get(key, lambda: _INDICATORS_FLIGHT.run(key, render))
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "no-cache"},
    )


@router.get(
    "/{course_id}",
    response_model=PublicCourse,
    summary="Consultar curso cadastrado",
    responses={404: {"description": "Curso inexistente."}},
    dependencies=[NoStore],
)
async def get_course(
    service: PublicCourseServiceDep,
    course_id: Annotated[
        int,
        Path(
            gt=0, le=2**31 - 1, description="ID local do curso no Followw (courses.id)."
        ),
    ],
) -> PublicCourse:
    return await service.get_course(course_id)


@router.get(
    "/{course_id}/indicators",
    response_model=CourseIndicatorsDetail,
    summary="Histórico do PAS e métricas institucionais DPO/UnB de um curso",
    responses={404: {"description": "Curso inexistente."}},
)
async def get_course_indicators(
    service: PublicCourseServiceDep,
    course_id: Annotated[
        int,
        Path(
            gt=0, le=2**31 - 1, description="ID local do curso no Followw (courses.id)."
        ),
    ],
    degree: Annotated[str | None, Query(max_length=80)] = None,
    modality: Annotated[str | None, Query(max_length=80)] = None,
    preliminar: Annotated[
        bool | None,
        Query(
            description="Se omitido, usa a política padrão do painel administrativo."
        ),
    ] = None,
) -> Response:
    effective_prelim = await service.resolve_preliminary(preliminar)
    key = f"detail|{tamburetei.snapshot_version()}|{course_id}|{degree}|{modality}|{int(effective_prelim)}"

    async def render() -> bytes:
        data = await service.get_course_indicators(
            course_id,
            degree=degree,
            modality=modality,
            include_preliminary=effective_prelim,
        )
        return _DETAIL_ADAPTER.dump_json(data)

    body = await COURSE_INDICATORS_CACHE.get(
        key, lambda: _INDICATORS_FLIGHT.run(key, render)
    )
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "no-cache"},
    )


@router.get(
    "/{course_id}/curriculum",
    response_model=CourseCurriculum,
    summary="Consultar currículo do curso pelo ingresso",
    description=(
        "Seleciona, entre as matrizes ativas cadastradas, a vigência mais recente anterior ou igual ao ingresso; "
        "antes da primeira vigência, usa a mais antiga. "
        "Entre matrizes da mesma vigência, vale a de maior revisão do código, salvo se curriculum_sigaa_id escolher outra. "
        "As matérias vêm agrupadas por período, com optativas no período 0 e complementares em uma lista própria. "
        "Nome, carga horária e requisitos vêm do catálogo gravado; dados ausentes ficam nulos. Não consulta o SIGAA."
    ),
    responses={
        404: {
            "description": "Curso inexistente, sem currículo ativo ou matriz indisponível para o ingresso."
        },
    },
    dependencies=[NoStore],
)
async def get_curriculum(
    service: PublicCourseServiceDep,
    course_id: Annotated[
        int,
        Path(
            gt=0,
            le=2**31 - 1,
            description="ID local do curso no Followw (courses.id), distinto do ID do SIGAA.",
        ),
    ],
    entry_semester: Annotated[
        str,
        Query(
            pattern=r"^[0-9]{4}\.[0-9]$",
            description="Semestre de ingresso, no formato AAAA.P.",
        ),
    ],
    curriculum_sigaa_id: Annotated[
        int | None,
        Query(
            gt=0,
            le=2**31 - 1,
            description="ID no SIGAA de outra matriz com a mesma vigência selecionada.",
        ),
    ] = None,
    total_workload: Annotated[
        int | None,
        Query(
            gt=0,
            le=2**31 - 1,
            description="Carga horária total exigida do aluno: prefere a matriz que fecha com ela.",
        ),
    ] = None,
    latest_active: Annotated[
        bool,
        Query(
            description="Sem ID explícito, prioriza a matriz ativa mais recente do turno, mesmo com vigência futura."
        ),
    ] = False,
) -> CourseCurriculum:
    return await service.get_curriculum(
        course_id, entry_semester, curriculum_sigaa_id, total_workload, latest_active
    )
