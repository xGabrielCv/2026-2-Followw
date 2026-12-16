import type { ReactNode } from 'react';

import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Star } from 'lucide-react';

import { QueryState } from '#/components/QueryState';
import { CourseSection } from '#/components/search/CourseSection';
import { ProfessorSection } from '#/components/search/ProfessorSection';
import { titleCase } from '#/lib/profile';
import { coursesQueryOptions } from '#/queries/courses';
import { meQueryOptions } from '#/queries/me';
import { professorsQueryOptions } from '#/queries/professors';

export type CatalogCategory = 'courses' | 'professors';

export const catalogQueryOptions = {
    courses: coursesQueryOptions(null),
    professors: professorsQueryOptions(null)
};

/** Sem texto, as abas Cursos e Docentes listam o catálogo inteiro (docentes filtrados pelo semestre quando escolhido). */
export function CatalogResults({
    category,
    semester
}: {
    category: CatalogCategory;
    semester?: string;
}) {
    return category === 'courses' ? <CourseCatalog /> : <ProfessorCatalog semester={semester} />;
}

// O curso mais usado no Followw: aparece em destaque para quem ainda não entrou.
const DEFAULT_COURSE = 'Engenharia de Software';

/**
 * Atalho no topo da lista: o curso de quem está logado ou, sem login, uma busca pronta por
 * Engenharia de Software (sem pedido extra à API até o toque).
 */
const FEATURED_CLASS =
    'flex items-center gap-3 rounded-2xl bg-primary/5 p-3 text-sm ring-1 ring-primary/20 hover:bg-primary/10';

function featured(label: string, name: string) {
    return (
        <>
            <Star className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0">
                <span className="block text-xs text-muted-foreground">{label}</span>
                <strong className="wrap-anywhere">{name}</strong>
            </span>
        </>
    );
}

function FeaturedCourse() {
    const { data: user } = useQuery(meQueryOptions);
    const own = user?.course ?? null;
    return own ? (
        <Link to="/cursos/$id" params={{ id: own.id }} className={FEATURED_CLASS}>
            {featured('Seu curso', titleCase(own.name))}
        </Link>
    ) : (
        <Link
            to="/buscar"
            search={{ category: 'courses', q: DEFAULT_COURSE }}
            className={FEATURED_CLASS}
        >
            {featured('Curso mais usado no Followw', DEFAULT_COURSE)}
        </Link>
    );
}

function CourseCatalog() {
    return (
        <>
            <FeaturedCourse />
            <Catalog
                query={useQuery(catalogQueryOptions.courses)}
                noun="cursos"
                empty="Nenhum curso cadastrado."
            >
                {(page) => <CourseSection page={page} q={null} />}
            </Catalog>
        </>
    );
}

function ProfessorCatalog({ semester }: { semester?: string }) {
    return (
        <Catalog
            query={useQuery(professorsQueryOptions(null, 1, semester))}
            noun="docentes"
            empty="Nenhum docente cadastrado neste semestre."
        >
            {(page) => <ProfessorSection page={page} q={null} semester={semester} />}
        </Catalog>
    );
}

function Catalog<T extends { total: number }>({
    query,
    noun,
    empty,
    children
}: {
    query: UseQueryResult<T, unknown>;
    noun: string;
    empty: string;
    children: (page: T) => ReactNode;
}) {
    return (
        <QueryState
            query={query}
            loading={`Carregando ${noun}...`}
            error={`Não foi possível carregar os ${noun}.`}
            stale={`Não foi possível atualizar os ${noun}. Exibindo os dados salvos.`}
            className="justify-center"
        >
            {(page) =>
                page.total ? (
                    children(page)
                ) : (
                    <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
                )
            }
        </QueryState>
    );
}
