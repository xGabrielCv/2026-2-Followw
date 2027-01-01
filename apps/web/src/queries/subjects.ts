import type { Classroom } from '#/queries/classrooms';
import type { components, operations } from '#/queries/schema.gen';

import { coursePeriod } from '#/lib/profile';
import { api } from '#/queries/api';
import { finalGrade } from '#/queries/classrooms';

export type CatalogSubject = components['schemas']['CatalogSubject'];
export type SubjectClassroom = components['schemas']['SubjectClassroom'];
export type Requirements = components['schemas']['CatalogRequirements'];
export type SubjectKind = NonNullable<CatalogSubject['kind']>;
type RequirementFields = Pick<
    CatalogSubject,
    | 'prerequisites'
    | 'corequisites'
    | 'equivalences'
    | 'specific_equivalences'
    | 'curriculum_prerequisites'
    | 'curriculum_corequisites'
    | 'offered_prerequisites'
    | 'offered_corequisites'
    | 'offered_equivalences'
    | 'offered_specific_equivalences'
>;

export const subjectKindLabels: Record<SubjectKind, string> = {
    mandatory: 'Obrigatória',
    optional: 'Optativa',
    free: 'Módulo livre'
};
export type SubjectsQuery = NonNullable<
    operations['search_subjects_public_subjects_get']['parameters']['query']
>;

function groupKey(group: Requirements[number]) {
    return [...new Set(group.map(({ code }) => code.trim().toUpperCase()))].toSorted().join('|');
}

export function effectiveEquivalences({
    equivalences,
    specific_equivalences
}: Pick<CatalogSubject, 'equivalences'> & {
    specific_equivalences?: CatalogSubject['specific_equivalences'];
}) {
    const groups = [...(equivalences ?? []), ...(specific_equivalences ?? [])];
    return [...new Map(groups.map((group) => [groupKey(group), group])).values()];
}

/** Requisitos que a API filtra para exibição; sem grupo com oferta, preserva os do SIGAA. */
export function displayedRequirements(subject: RequirementFields) {
    const curriculum = subject.curriculum_prerequisites;
    const recent = subject.offered_prerequisites;
    const equivalences = subject.offered_equivalences ?? subject.equivalences;
    const shown = new Set((equivalences ?? []).map(groupKey));
    const specific = subject.specific_equivalences?.filter(
        (group) => group.length > 0 && !shown.has(groupKey(group))
    );
    return {
        prerequisites: curriculum ?? (recent?.length ? recent : subject.prerequisites),
        corequisites:
            subject.curriculum_corequisites ?? subject.offered_corequisites ?? subject.corequisites,
        equivalences,
        specificEquivalences: specific?.length ? specific : null
    };
}

export const SEARCH_MIN_LENGTH = 3;
export const SEARCH_MAX_LENGTH = 32;
const APPROVED = new Set(['SS', 'MS', 'MM']);

/** Texto válido da busca; fora dos limites mantém o anterior. */
export function searchText(q: string, previous: string | null = null): string | null {
    const text = q.trim();
    if (!text) return null;
    return text.length < SEARCH_MIN_LENGTH || text.length > SEARCH_MAX_LENGTH ? previous : text;
}

export const subjectsQueryOptions = (query: SubjectsQuery) =>
    api.queryOptions('get', '/public/subjects', { params: { query } });

/** As matérias do departamento com turma no semestre; se nenhuma tiver, todas, sem turmas. */
export const unitOfferQueryOptions = (unit: string, semester?: string) =>
    subjectsQueryOptions({ unit, offered: true, ...(semester && { semester }) });

export const offerPageQueryOptions = (semester: string, page: number) =>
    api.queryOptions('get', '/public/subjects/catalog', { params: { query: { semester, page } } });

export const offerSemestersQueryOptions = api.queryOptions('get', '/public/subjects/semesters');

export function approvedCodes(history: Classroom[]): Set<string> {
    return new Set(
        history.filter((c) => APPROVED.has(finalGrade(c) ?? '')).map((c) => c.subject.code)
    );
}

export function takenCodes(history: Classroom[], approved = approvedCodes(history)): Set<string> {
    const taken = new Set(approved);
    for (const c of history) if (c.status === 'cursando') taken.add(c.subject.code);
    return taken;
}

/** Feita pela própria matéria ou por um grupo inteiro de equivalências (gerais ou específicas). */
export function covered(
    codes: Set<string> | null | undefined,
    subject: Pick<CatalogSubject, 'code' | 'equivalences'> & {
        specific_equivalences?: CatalogSubject['specific_equivalences'];
    }
): boolean {
    if (!codes) return false;
    return (
        codes.has(subject.code) ||
        effectiveEquivalences(subject).some(
            (group) => group.length > 0 && group.every((r) => codes.has(r.code))
        )
    );
}

export const subjectRequirementLabel = ({ code, subject }: Requirements[number][number]) =>
    subject?.name ?? code;

export type Occupancy = 'free' | 'filling' | 'full';

export interface Seats {
    vacancies: number;
    occupied: number;
    available: number;
    occupancy: Occupancy;
}

/** Cheia a partir de 100% e enchendo acima de 75%; `null` sem os números do SIGAA. */
export function seats({ vacancies, occupied }: SubjectClassroom): Seats | null {
    if (vacancies == null || occupied == null) return null;
    const ratio = vacancies > 0 ? occupied / vacancies : 1;
    return {
        vacancies,
        occupied,
        available: Math.max(0, vacancies - occupied),
        occupancy: ratio >= 1 ? 'full' : ratio > 0.75 ? 'filling' : 'free'
    };
}

export const withClassrooms = (subjects: CatalogSubject[]) =>
    subjects.filter((subject) => subject.classrooms.length > 0);

export function currentCurriculumPeriod(
    entry: string | null | undefined,
    semester: string | undefined
): number | null {
    return coursePeriod(entry ?? null, semester);
}
