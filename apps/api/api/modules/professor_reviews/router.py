from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header

from api.cache import NoStore
from api.errors import SIGAA_ERRORS
from api.flags import require_enabled
from api.modules.community.permissions import CommunityWriteDep
from api.modules.community.review_queue import Held, held_response
from api.modules.professor_reviews.service import (
    CreatedReview,
    NewReview,
    Review,
    ReviewInput,
    ReviewServiceDep,
)
from api.rate_limit import publish_quota

router = APIRouter()

Token = Annotated[
    str,
    Header(
        alias="X-Review-Token",
        min_length=16,
        max_length=128,
        description="A credencial da avaliação guardada no navegador.",
    ),
]
_NOT_FOUND = {404: {"description": "Avaliação não encontrada ou segredo errado."}}


# O login só restringe aos alunos da UnB: quem avaliou nunca é gravado.
@router.post(
    "",
    response_model=CreatedReview,
    status_code=201,
    summary="Avaliar um docente anonimamente",
    responses={**SIGAA_ERRORS, 404: {"description": "Docente não encontrado."}},
    dependencies=[NoStore, require_enabled("reviews"), publish_quota("reviews", 30)],
)
async def create_review(
    _: CommunityWriteDep, service: ReviewServiceDep, body: NewReview
) -> CreatedReview:
    result = await service.create(body)
    return held_response(result) if isinstance(result, Held) else result


@router.put(
    "/{review_id}",
    response_model=Review,
    summary="Editar a própria avaliação",
    responses=_NOT_FOUND,
    dependencies=[NoStore, require_enabled("reviews"), publish_quota("reviews", 30)],
)
async def update_review(
    _: CommunityWriteDep,
    service: ReviewServiceDep,
    review_id: UUID,
    token: Token,
    body: ReviewInput,
) -> Review:
    result = await service.update(review_id, token, body)
    if isinstance(result, Held):
        return held_response(result, created=False)
    return result


@router.delete(
    "/{review_id}",
    status_code=204,
    summary="Apagar a própria avaliação",
    responses=_NOT_FOUND,
)
async def delete_review(
    _: CommunityWriteDep, service: ReviewServiceDep, review_id: UUID, token: Token
) -> None:
    await service.delete(review_id, token)
