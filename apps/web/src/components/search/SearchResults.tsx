import { noop, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';

import type { SearchResult, SearchType } from '#/queries/search';

import { QueryState } from '#/components/QueryState';
import { CourseSection } from '#/components/search/CourseSection';
import { ProfessorSection } from '#/components/search/ProfessorSection';
import { TurmaSection } from '#/components/search/TurmaSection';
import { searchTypes, withoutClassesMessage } from '#/lib/search-categories';
import { refreshQuery } from '#/queries/refresh';
import { offerSearchQueryOptions } from '#/queries/search';
import { withClassrooms } from '#/queries/subjects';

/** Cursos, docentes e matérias pedidos em `types` numa só consulta. */
export function SearchResults({
    text,
    types,
    empty,
    currentPeriod,
    taken,
    semester,
    onShowCategory,
    children
}: {
    text: string;
    types: SearchType[] | undefined;
    // semestre das turmas; ausente, o padrão da API
    semester?: string;
    empty: string;
    currentPeriod: number | null;
    taken: Set<string> | null;
    // na aba Todos, cursos e docentes viram prévias que levam à aba própria
    onShowCategory?: (category: 'courses' | 'professors') => void;
    // vem do SIGAA e demora mais: fica embaixo, e só aparece depois do que já se pode tocar
    children?: ReactNode;
}) {
    const client = useQueryClient();
    const options = offerSearchQueryOptions(text, types, semester);
    const result = useQuery(options);
    // a aba da categoria reaproveita a primeira página já carregada
    const showCategory =
        onShowCategory &&
        ((category: 'courses' | 'professors') => {
            const data = client.getQueryData<SearchResult>(options.queryKey)?.[category];
            if (data)
                client.setQueryData(
                    offerSearchQueryOptions(text, searchTypes[category], semester).queryKey,
                    (old) =>
                        old ?? { subjects: null, courses: null, professors: null, [category]: data }
                );
            onShowCategory(category);
        });
    const refresh = () => void refreshQuery(client, options).catch(noop);
    return (
        <div aria-busy={result.isFetching} className="flex flex-col gap-5">
            <QueryState
                query={result}
                loading="Buscando..."
                error="Não foi possível buscar."
                stale="Não foi possível atualizar a busca. Exibindo os dados salvos."
                className="justify-center"
            >
                {({ courses, professors, subjects }) => {
                    const offered = withClassrooms(subjects ?? []);
                    const found =
                        courses?.items.length || professors?.items.length || offered.length;
                    // nova busca volta os limites de cada seção ao início
                    return found ? (
                        <Fragment key={text}>
                            {courses && (
                                <CourseSection
                                    page={courses}
                                    q={text}
                                    onShowAll={showCategory && (() => showCategory('courses'))}
                                />
                            )}
                            {professors && (
                                <ProfessorSection
                                    page={professors}
                                    q={text}
                                    semester={semester}
                                    onShowAll={showCategory && (() => showCategory('professors'))}
                                />
                            )}
                            <TurmaSection
                                title="Matérias"
                                subjects={offered}
                                currentPeriod={currentPeriod}
                                taken={taken}
                                onOpenDetails={refresh}
                            />
                        </Fragment>
                    ) : (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                            {subjects?.length ? withoutClassesMessage(subjects, semester) : empty}
                        </p>
                    );
                }}
            </QueryState>
            {children && <div hidden={result.isPending}>{children}</div>}
        </div>
    );
}
