import { createFileRoute, useHydrated } from '@tanstack/react-router';
import { BookOpen } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import {
    createStandardSchemaV1,
    parseAsBoolean,
    parseAsString,
    parseAsStringLiteral
} from 'nuqs/server';

import type { ProfessorOrder } from '#/queries/reviews';

import { ErrorCard, ErrorState, StaleDataNotice } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { SearchHint } from '#/components/MinHint';
import { ProfessorCard } from '#/components/search/ProfessorCard';
import { SearchField } from '#/components/SearchField';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { useDebounced } from '#/lib/debounce';
import { api } from '#/queries/api';

const ORDERS: ProfessorOrder[] = ['best', 'worst', 'reviews', 'name'];
const ORDER_LABELS: Record<ProfessorOrder, string> = {
    best: 'Melhores',
    worst: 'Piores',
    reviews: 'Mais avaliados',
    name: 'A–Z'
};
// a API aceita de 3 a 32 caracteres
const valid = (text: string) => (text.length >= 3 ? text : undefined);

const avaliacoesParsers = {
    q: parseAsString.withDefault(''),
    subject: parseAsString.withDefault(''),
    order: parseAsStringLiteral(ORDERS).withDefault('best'),
    rated: parseAsBoolean.withDefault(false)
};

export const Route = createFileRoute('/_app/avaliacoes')({
    validateSearch: createStandardSchemaV1(avaliacoesParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Avaliações de professores | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/mais" title="Avaliações de professores" />
    },
    errorComponent: ErrorState,
    component: AvaliacoesPage
});

function AvaliacoesPage() {
    const [search, setSearch] = useQueryStates(avaliacoesParsers, {
        history: 'replace',
        scroll: false
    });
    const q = useDebounced(search.q.trim());
    const subject = useDebounced(search.subject.trim());

    return (
        <div className="flex flex-col gap-4 pb-8">
            <div className="flex flex-col gap-2">
                <SearchField
                    value={search.q}
                    maxLength={32}
                    placeholder="Nome do professor..."
                    aria-label="Buscar professor pelo nome"
                    onChange={(event) => void setSearch({ q: event.target.value || null })}
                />
                <SearchField
                    icon={<BookOpen />}
                    value={search.subject}
                    maxLength={32}
                    placeholder="Matéria que deu (nome ou código)..."
                    aria-label="Filtrar professores pela matéria"
                    onChange={(event) => void setSearch({ subject: event.target.value || null })}
                />
                <SearchHint value={search.q || search.subject} />
            </div>
            <div className="-my-2 flex flex-col">
                <TabFilter
                    label="Ordenar"
                    value={search.order}
                    options={ORDERS}
                    labels={ORDER_LABELS}
                    onChange={(order) => void setSearch({ order: order === 'best' ? null : order })}
                />
                <TabFilter
                    label="Mostrar"
                    value={search.rated ? 'rated' : 'all'}
                    options={['all', 'rated'] as const}
                    labels={{ all: 'Todos os docentes', rated: 'Só avaliados' }}
                    onChange={(value) => void setSearch({ rated: value === 'rated' || null })}
                />
            </div>
            {(search.order === 'best' || search.order === 'worst') && !search.rated && (
                <p className="-mt-1 px-1 text-xs text-muted-foreground">
                    Quem ainda não tem avaliação conta como nota zero no ranking.
                </p>
            )}
            <Ranking
                q={valid(q)}
                subject={valid(subject)}
                order={search.order}
                rated={search.rated}
            />
        </div>
    );
}

function Ranking({
    q,
    subject,
    order,
    rated
}: {
    q?: string;
    subject?: string;
    order: ProfessorOrder;
    rated: boolean;
}) {
    const hydrated = useHydrated();
    const pages = api.useInfiniteQuery(
        'get',
        '/public/professors',
        { params: { query: { q, subject, order, rated: rated || undefined } } },
        {
            initialPageParam: 1,
            pageParamName: 'page',
            getNextPageParam: (last) =>
                last.page * last.page_size < last.total ? last.page + 1 : undefined
        }
    );

    if (!hydrated || pages.isPending) return <LoadingText>Carregando docentes...</LoadingText>;
    if (pages.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível carregar os docentes."
                onRetry={() => pages.refetch()}
            />
        );

    const items = pages.data.pages.flatMap((page) => page.items);
    const total = pages.data.pages[0]?.total ?? 0;
    const ranked = order === 'best' || order === 'worst' || order === 'reviews';
    if (items.length === 0)
        return (
            <div className="flex flex-col gap-2">
                {pages.isError && <StaleDataNotice subject="os docentes" />}
                <p className="py-8 text-center text-sm text-muted-foreground">
                    Nenhum docente encontrado com esses filtros.
                </p>
            </div>
        );

    return (
        <section aria-label="Docentes" className="flex flex-col gap-2">
            {pages.isError && <StaleDataNotice subject="os docentes" />}
            <p className="px-1 text-xs text-muted-foreground">
                {total} {total === 1 ? 'docente' : 'docentes'}
            </p>
            <ol className="flex flex-col gap-2">
                {items.map((professor, index) => (
                    <li key={professor.siape}>
                        <ProfessorCard
                            professor={professor}
                            rank={ranked ? index + 1 : undefined}
                        />
                    </li>
                ))}
            </ol>
            {pages.hasNextPage && (
                <Button
                    variant="outline"
                    className="self-center"
                    disabled={pages.isFetchingNextPage}
                    onClick={() => void pages.fetchNextPage()}
                >
                    {pages.isFetchingNextPage ? 'Carregando...' : 'Mostrar mais'}
                </Button>
            )}
        </section>
    );
}
