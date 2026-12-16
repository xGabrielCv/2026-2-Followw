from collections.abc import Collection
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import CurriculumComponent, Subject
from api.equivalences import effective_equivalences, load_curriculum_equivalences
from api.modules.recommendations.ranking import (
    CatalogSubject,
    Component,
    components_by_code,
)
from api.schemas import normalize


class RecommendationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def components(self, curriculum_id: UUID) -> dict[str, Component]:
        return components_by_code(
            [
                Component.model_validate(c)
                for c in await self._session.scalars(
                    select(CurriculumComponent).where(
                        CurriculumComponent.curriculum_id == curriculum_id
                    )
                )
            ]
        )

    async def catalog(
        self, codes: Collection[str], curriculum_id: UUID | None = None
    ) -> dict[str, CatalogSubject]:
        """Os componentes pelos códigos normalizados, como os grava o seed."""
        if not codes:
            return {}
        subjects = list(
            await self._session.scalars(select(Subject).where(Subject.code.in_(codes)))
        )
        specific = await load_curriculum_equivalences(
            self._session, curriculum_id, {subject.code for subject in subjects}
        )
        return {
            normalize(subject.code): CatalogSubject.model_validate(subject).model_copy(
                update={"equivalences": effective_equivalences(subject, specific)}
            )
            for subject in subjects
        }
