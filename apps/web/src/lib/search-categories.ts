import type { SearchType } from '#/queries/search';

import { plural } from '#/lib/plural';
import { titleCase } from '#/lib/profile';

export const SEARCH_CATEGORIES = [
    'all',
    'classrooms',
    'courses',
    'professors',
    'internships'
] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];

export const searchCategoryLabels: Record<SearchCategory, string> = {
    all: 'Todos',
    classrooms: 'Matérias',
    courses: 'Cursos',
    professors: 'Docentes',
    internships: 'Estágios'
};

/** Tipos que cada aba pede à busca; Todos não filtra. */
export const searchTypes: Record<SearchCategory, SearchType[] | undefined> = {
    all: undefined,
    classrooms: ['subjects'],
    courses: ['courses'],
    professors: ['professors'],
    internships: undefined
};

export const searchEmptyMessages: Record<SearchCategory, string> = {
    all: 'Nenhum resultado encontrado. Tente mudar a busca.',
    classrooms: 'Nenhuma matéria encontrada. Tente mudar a busca.',
    courses: 'Nenhum curso encontrado. Tente mudar a busca.',
    professors: 'Nenhum docente encontrado. Tente mudar a busca.',
    internships: 'Nenhum estágio encontrado. Tente mudar a busca.'
};

const MAX_NAMED = 3;

/** A matéria existe, mas o semestre escolhido não tem turma dela: dizer que nada foi achado confunde. */
export function withoutClassesMessage(
    subjects: readonly { code: string; name: string }[],
    semester: string | undefined
): string {
    const named = subjects
        .slice(0, MAX_NAMED)
        .map((subject) => `${titleCase(subject.name)} (${subject.code})`);
    const rest = subjects.length - named.length;
    if (rest) named.push(`mais ${plural(rest, 'matéria', 'matérias')}`);
    const when = semester ? `em ${semester}` : 'neste semestre';
    return `Sem turma ${when}: ${named.join(', ')}. Escolha outro semestre para ver as turmas.`;
}

export const showsSubjects = (category: SearchCategory) =>
    category === 'all' || category === 'classrooms';
