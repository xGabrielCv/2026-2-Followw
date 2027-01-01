import { keepPreviousData, noop, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { QueryState } from '#/components/QueryState';
import { TurmaSection } from '#/components/search/TurmaSection';
import { Button } from '#/components/ui/button';
import { withoutClassesMessage } from '#/lib/search-categories';
import { refreshQuery } from '#/queries/refresh';
import { offerPageQueryOptions, unitOfferQueryOptions, withClassrooms } from '#/queries/subjects';

export function OfferResults({
    semester,
    currentPeriod,
    taken
}: {
    semester: string;
    currentPeriod?: number | null;
    taken?: Set<string> | null;
}) {
    const [page, setPage] = useState(1);
    const top = useRef<HTMLHeadingElement>(null);
    const options = offerPageQueryOptions(semester, page);
    const result = useQuery(options);
    const client = useQueryClient();
    function go(next: number) {
        setPage(next);
        top.current?.focus({ preventScroll: true });
        top.current?.scrollIntoView({ block: 'center' });
    }
    return (
        <section className="flex flex-col gap-3" aria-busy={result.isFetching}>
            <h2 ref={top} tabIndex={-1} className="text-base font-bold">
                Matérias com turmas · {semester}
            </h2>
            <QueryState
                query={result}
                loading="Carregando turmas..."
                error="Não foi possível carregar as turmas."
                stale="Exibindo a oferta salva."
            >
                {({ items, has_more }) => (
                    <>
                        {items.length ? (
                            <TurmaSection
                                key={page}
                                subjects={items}
                                currentPeriod={currentPeriod}
                                taken={taken}
                                onOpenDetails={() => void refreshQuery(client, options).catch(noop)}
                            />
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Nenhuma turma disponível nesta página.
                            </p>
                        )}
                        {(page > 1 || has_more) && (
                            <nav
                                aria-label="Páginas da oferta"
                                className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={page === 1}
                                    onClick={() => go(page - 1)}
                                >
                                    Anterior
                                </Button>
                                <span>Página {page}</span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={!has_more}
                                    onClick={() => go(page + 1)}
                                >
                                    Próxima
                                </Button>
                            </nav>
                        )}
                    </>
                )}
            </QueryState>
        </section>
    );
}

/** Matérias da unidade, listadas sem texto de busca. */
export function SubjectResults({
    unit,
    currentPeriod,
    taken,
    semester
}: {
    unit: string;
    semester?: string;
    currentPeriod: number | null;
    taken: Set<string> | null;
}) {
    const client = useQueryClient();
    const options = unitOfferQueryOptions(unit, semester);
    const result = useQuery({ ...options, placeholderData: keepPreviousData });
    const refresh = () => void refreshQuery(client, options).catch(noop);
    return (
        <div aria-busy={result.isFetching} className="flex flex-col gap-5">
            <QueryState
                query={result}
                loading="Buscando matérias..."
                error="Não foi possível buscar as matérias."
                stale="Não foi possível atualizar as matérias. Exibindo os dados salvos."
                className="justify-center"
            >
                {(data) => {
                    const subjects = withClassrooms(data);
                    return (
                        <>
                            <TurmaSection
                                key={`${unit}:${semester ?? ''}`}
                                title={`Matérias da ${unit}`}
                                subjects={subjects}
                                currentPeriod={currentPeriod}
                                taken={taken}
                                onOpenDetails={refresh}
                            />
                            {subjects.length === 0 && (
                                <p className="py-8 text-center text-sm text-muted-foreground">
                                    {data.length
                                        ? withoutClassesMessage(data, semester)
                                        : 'Nenhuma matéria encontrada. Tente mudar a busca.'}
                                </p>
                            )}
                        </>
                    );
                }}
            </QueryState>
        </div>
    );
}
