from collections.abc import Container, Iterable, Mapping
from dataclasses import dataclass
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from api.db.models import Course, Professor, Requirements, Subject, Unit

# Número que cabe na coluna vira o id; o resto é sigla ou nome, nunca só dígitos.
UnitFilter = Annotated[
    Annotated[int, Field(gt=0, le=2**31 - 1)]
    | Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"[^0-9]")],
    Field(union_mode="left_to_right"),
]

SearchText = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=3,
        max_length=32,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
]


# No painel, um número de chamado ("#7") ou uma sigla já é uma busca útil.
PanelSearch = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=60,
        pattern=r"^[^\x00-\x1f\x7f]+$",
    ),
]


class UnitRef(BaseModel):
    """Unidade acadêmica: `id` do SIGAA, `code` a sigla (ex.: FCTE)."""

    model_config = ConfigDict(frozen=True, from_attributes=True)

    id: int
    code: str | None
    name: str


def unit_ref(unit: Unit | None) -> UnitRef | None:
    return UnitRef.model_validate(unit) if unit else None


class CourseRef(BaseModel):
    model_config = ConfigDict(frozen=True, from_attributes=True)

    id: int
    name: str
    shift: str | None


def course_ref(course: Course | None) -> CourseRef | None:
    return CourseRef.model_validate(course) if course else None


class UserSubject(BaseModel):
    """O componente como o cache guarda, pelo código."""

    model_config = ConfigDict(frozen=True)

    code: str
    name: str
    hours: int | None = None
    unit: UnitRef | None = None


class SubjectReference(BaseModel):
    code: str
    name: str
    same_name_equivalents: list[str] = Field(
        default_factory=list,
        exclude_if=lambda codes: not codes,
        description="Outros códigos da consulta com mesmo nome e equivalência geral individual nos dois sentidos.",
    )


class SubjectRequirement(BaseModel):
    code: str
    subject: SubjectReference | None = None


type CatalogRequirements = list[list[SubjectRequirement]]


def _ref_entry(
    code: str, refs: Mapping[str, SubjectReference | str]
) -> SubjectReference | None:
    entry = refs.get(code)
    if entry is None or isinstance(entry, SubjectReference):
        return entry
    return SubjectReference(code=code, name=entry)


def named_requirements(
    requirements: Requirements | None,
    refs: Mapping[str, SubjectReference | str],
) -> CatalogRequirements | None:
    if requirements is None:
        return None
    return [
        [
            SubjectRequirement(code=code, subject=_ref_entry(code, refs))
            for code in group
        ]
        for group in requirements
    ]


def normalize(code: str) -> str:
    return code.strip().upper()


@dataclass
class RequirementOffers:
    recent: set[str]
    semester: set[str]


class DisplayedRequirements(BaseModel):
    """Requisitos só para exibição; os completos continuam valendo na validação."""

    # Grupos inteiros na matriz ou, sem nenhum, os com turmas; nulo sem matriz.
    curriculum_prerequisites: CatalogRequirements | None = None
    curriculum_corequisites: CatalogRequirements | None = None
    # Pré-requisitos com oferta regular recente e demais grupos com oferta no semestre.
    offered_prerequisites: CatalogRequirements | None = None
    offered_corequisites: CatalogRequirements | None = None
    offered_equivalences: CatalogRequirements | None = None
    offered_specific_equivalences: CatalogRequirements | None = None


def displayed_requirements(
    subject: Subject,
    refs: Mapping[str, SubjectReference | str],
    curriculum: Container[str] | None,
    offered: RequirementOffers | set[str],
    *,
    equivalences: Requirements | None = None,
    specific_equivalences: Requirements | None = None,
) -> dict[str, CatalogRequirements | None]:
    """Campos de `DisplayedRequirements`; `curriculum` e `offered` normalizados."""
    offers = (
        offered
        if isinstance(offered, RequirementOffers)
        else RequirementOffers(recent=offered, semester=offered)
    )
    return {
        "curriculum_prerequisites": _curriculum_requirements(
            subject.prerequisites, refs, curriculum, offers.semester
        ),
        "curriculum_corequisites": _curriculum_requirements(
            subject.corequisites, refs, curriculum, offers.semester
        ),
        "offered_prerequisites": _requirements_within(
            subject.prerequisites, refs, offers.recent
        ),
        "offered_corequisites": _requirements_within(
            subject.corequisites, refs, offers.semester
        ),
        "offered_equivalences": _requirements_within(
            subject.equivalences if equivalences is None else equivalences,
            refs,
            offers.semester,
        ),
        "offered_specific_equivalences": _requirements_within(
            specific_equivalences, refs, offers.semester
        ),
    }


def _curriculum_requirements(
    requirements: Requirements | None,
    refs: Mapping[str, SubjectReference | str],
    curriculum: Container[str] | None,
    offered: set[str],
) -> CatalogRequirements | None:
    if not curriculum or requirements is None:
        return None
    return _requirements_within(requirements, refs, curriculum) or _requirements_within(
        requirements, refs, offered
    )


def groups_within(requirements: Requirements, codes: Container[str]) -> Requirements:
    """Grupos não vazios cujos códigos estão todos em `codes` (normalizados)."""
    return [
        group
        for group in requirements
        if group and all(normalize(code) in codes for code in group)
    ]


def _requirements_within(
    requirements: Requirements | None,
    refs: Mapping[str, SubjectReference | str],
    codes: Container[str],
) -> CatalogRequirements | None:
    if requirements is None:
        return None
    return named_requirements(groups_within(requirements, codes), refs)


def requirement_codes(
    subjects: Iterable[Subject],
    extra: Iterable[Requirements | None] = (),
) -> set[str]:
    base = {
        code
        for subject in subjects
        for requirements in (
            subject.prerequisites,
            subject.corequisites,
            subject.equivalences,
        )
        for group in requirements or []
        for code in group
    }
    return base | {
        code for requirements in extra for group in requirements or [] for code in group
    }


class ProfessorRef(BaseModel):
    """Docente de uma turma; `siape` nulo quando está fora do catálogo."""

    model_config = ConfigDict(frozen=True, from_attributes=True)

    siape: int | None
    name: str
    photo: str | None
    email: str | None


def professor_refs(professors: list[Professor]) -> tuple[ProfessorRef, ...]:
    return tuple(ProfessorRef.model_validate(professor) for professor in professors)


class ClassroomOffer(BaseModel):
    """Docentes da turma e vagas como o último seed as gravou."""

    professors: tuple[ProfessorRef, ...] = ()
    vacancies: int | None = Field(
        default=None, description="Vagas na coleta do seed, não em tempo real."
    )
    occupied: int | None = Field(
        default=None, description="Ocupação na coleta do seed, não em tempo real."
    )
