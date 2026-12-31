import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { BookOpen, ChevronRight, FolderOpen, Plus } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1, parseAsString, parseAsStringLiteral } from 'nuqs/server';
import { useState } from 'react';

import { ErrorCard, ErrorState, StaleDataNotice } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { RequestList, RequestMaterialDialog } from '#/components/materials/RequestsPanel';
import { SearchHint } from '#/components/MinHint';
import { SearchField } from '#/components/SearchField';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { useDebounced } from '#/lib/debounce';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { allRequestsQueryOptions, materialSubjectsQueryOptions } from '#/queries/community';
import { stillComing } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { searchQueryOptions } from '#/queries/search';

const VIEWS = ['com-material', 'todas', 'pedidos'] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = {
    'com-material': 'Com material',
    todas: 'Outras disciplinas',
    pedidos: 'Pedidos'
};

const materiaisParsers = {
    q: parseAsString.withDefault(''),
    ver: parseAsStringLiteral(VIEWS).withDefault('com-material')
};

export const Route = createFileRoute('/_app/materiais')({
    validateSearch: createStandardSchemaV1(materiaisParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Material das matérias | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/mais" title="Material das matérias" />
    },
    errorComponent: ErrorState,
    component: MateriaisPage
});

function MateriaisPage() {
    return <Materials />;
}

function Materials() {
    const [{ q, ver }, setSearch] = useQueryStates(materiaisParsers, {
        history: 'replace',
        scroll: false
    });
    const text = useDebounced(q.trim());
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: Boolean(user) });
    // o cache pode chegar antes de a página hidratar; o SSR não o tem
    const hydrated = useHydrated();
    const mine = [
        ...new Map(
            ((hydrated && classrooms.data) || [])
                .filter((item) => item.current)
                .map((item) => [item.subject.code, item.subject])
        ).values()
    ];
    const { materialRequests } = useAppConfig();
    const views = materialRequests ? VIEWS : VIEWS.filter((view) => view !== 'pedidos');
    const all = ver === 'todas';
    // desligados no painel, os pedidos somem: a aba e o link direto caem na lista comum
    const requests = ver === 'pedidos' && materialRequests;

    return (
        <div className="flex flex-col gap-4 pb-8">
            <p className="text-sm text-muted-foreground">
                Provas, listas e resumos que os alunos compartilham por matéria, anonimamente. Dá
                para ver o de qualquer disciplina, mesmo as que você não cursa.
            </p>
            {user && (mine.length > 0 || !hydrated || stillComing(classrooms)) && (
                <section className="flex flex-col gap-2">
                    <h2 className="px-1 text-sm font-semibold text-muted-foreground">
                        Suas matérias deste semestre
                    </h2>
                    {/* uma linha só no celular: o lugar já fica guardado antes de as turmas chegarem */}
                    <div className="-mx-1 no-scrollbar flex min-h-9 gap-2 overflow-x-auto p-1 desk:flex-wrap">
                        {mine.length === 0 && (
                            <span className="h-7 w-48 rounded-full bg-muted motion-safe:animate-pulse">
                                <span className="sr-only">Carregando suas matérias...</span>
                            </span>
                        )}
                        {mine.map((subject) => (
                            <Link
                                key={subject.code}
                                to="/materiais/$code"
                                params={{ code: subject.code }}
                                className="shrink-0 rounded-full bg-card px-3 py-1.5 text-xs font-medium shadow-card ring-1 ring-foreground/8 hover:ring-primary/40"
                            >
                                <span className="font-semibold text-primary">{subject.code}</span>{' '}
                                {subject.name}
                            </Link>
                        ))}
                    </div>
                </section>
            )}
            <TabFilter
                label="Quais matérias mostrar"
                value={requests || ver !== 'pedidos' ? ver : 'com-material'}
                options={views}
                labels={VIEW_LABELS}
                onChange={(value) =>
                    void setSearch({ ver: value === 'com-material' ? null : value })
                }
            />
            <SearchField
                value={q}
                maxLength={32}
                onChange={(event) => void setSearch({ q: event.target.value || null })}
                placeholder={
                    all ? 'Qualquer disciplina, por nome ou código...' : 'Matéria ou código...'
                }
                aria-label={all ? 'Buscar qualquer disciplina' : 'Buscar matéria com material'}
            />
            <SearchHint value={q} />
            {requests ? (
                <RequestsView text={text} canAct={Boolean(user)} />
            ) : all ? (
                <AllSubjects text={text} />
            ) : (
                <WithMaterial text={text} />
            )}
        </div>
    );
}

function RequestsView({ text, canAct }: { text: string; canAct: boolean }) {
    const q = text.length >= 3 ? text : undefined;
    const open = useQuery(allRequestsQueryOptions('open', q));
    const done = useQuery(allRequestsQueryOptions('fulfilled', q));
    const hydrated = useHydrated();
    const [asking, setAsking] = useState(false);
    return (
        <section className="flex flex-col gap-3" aria-label="Pedidos de material">
            <div className="flex items-start justify-between gap-3 rounded-2xl bg-card p-4 shadow-card ring-1 ring-foreground/8">
                <p className="text-xs text-muted-foreground">
                    Procura uma prova ou lista que ninguém enviou? Peça aqui, só com opções da
                    lista. Se você tem o material, atenda um pedido: depois da verificação ele entra
                    direto na matéria.
                </p>
                {canAct && (
                    <Button size="sm" className="shrink-0" onClick={() => setAsking(true)}>
                        <Plus aria-hidden="true" />
                        Pedir
                    </Button>
                )}
            </div>
            {(!hydrated || open.isPending) && <LoadingText>Carregando pedidos...</LoadingText>}
            {open.isLoadingError && (
                <ErrorCard
                    message="Não foi possível carregar os pedidos."
                    onRetry={() => open.refetch()}
                />
            )}
            {hydrated && open.data && (
                <RequestList
                    open={open.data}
                    done={done.data ?? []}
                    canAct={canAct}
                    showSubject
                    emptyText={
                        text
                            ? 'Nenhum pedido encontrado para essa busca.'
                            : 'Nenhum pedido aberto no momento.'
                    }
                />
            )}
            {canAct && <RequestMaterialDialog open={asking} onOpenChange={setAsking} />}
        </section>
    );
}

function WithMaterial({ text }: { text: string }) {
    const hydrated = useHydrated();
    const subjects = useQuery(materialSubjectsQueryOptions(text.length >= 3 ? text : undefined));
    if (!hydrated || subjects.isPending) return <LoadingText>Carregando matérias...</LoadingText>;
    if (subjects.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível carregar as matérias."
                onRetry={() => subjects.refetch()}
            />
        );
    if (subjects.data.length === 0)
        return (
            <>
                {subjects.isError && <StaleDataNotice subject="as matérias" />}
                <p className="py-6 text-center text-sm text-muted-foreground">
                    {text
                        ? 'Nenhuma matéria com material encontrada. Tente em "Outras disciplinas".'
                        : 'Ninguém compartilhou material ainda. Busque uma disciplina em "Outras disciplinas".'}
                </p>
            </>
        );
    return (
        <>
            {subjects.isError && <StaleDataNotice subject="as matérias" />}
            <ul className="flex flex-col gap-2" aria-label="Matérias com material">
                {subjects.data.map((subject) => (
                    <SubjectLink
                        key={subject.code}
                        code={subject.code}
                        name={subject.name}
                        detail={`${subject.files} ${subject.files === 1 ? 'arquivo' : 'arquivos'}`}
                    />
                ))}
            </ul>
        </>
    );
}

function AllSubjects({ text }: { text: string }) {
    const enabled = text.length >= 3;
    const hydrated = useHydrated();
    const search = useQuery({ ...searchQueryOptions(text, ['subjects']), enabled });
    if (!enabled)
        return (
            <p className="py-6 text-center text-sm text-muted-foreground">
                Digite pelo menos 3 letras para buscar em todo o catálogo da UnB.
            </p>
        );
    if (!hydrated || search.isPending) return <LoadingText>Buscando disciplinas...</LoadingText>;
    if (search.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível buscar as disciplinas."
                onRetry={() => search.refetch()}
            />
        );
    const subjects = search.data.subjects ?? [];
    if (subjects.length === 0)
        return (
            <>
                {search.isError && <StaleDataNotice subject="as disciplinas" />}
                <p className="py-6 text-center text-sm text-muted-foreground">
                    Nenhuma disciplina encontrada.
                </p>
            </>
        );
    return (
        <>
            {search.isError && <StaleDataNotice subject="as disciplinas" />}
            <ul className="flex flex-col gap-2" aria-label="Disciplinas do catálogo">
                {subjects.map((subject) => (
                    <SubjectLink
                        key={subject.code}
                        code={subject.code}
                        name={subject.name}
                        detail="Ver material"
                        catalog
                    />
                ))}
            </ul>
        </>
    );
}

function SubjectLink({
    code,
    name,
    detail,
    catalog = false
}: {
    code: string;
    name: string;
    detail: string;
    catalog?: boolean;
}) {
    const Icon = catalog ? BookOpen : FolderOpen;
    return (
        <li>
            <Link
                to="/materiais/$code"
                params={{ code }}
                className="group flex items-center gap-3 rounded-2xl bg-card p-3 shadow-card ring-1 ring-foreground/8 hover:ring-primary/40"
            >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info">
                    <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-xs font-semibold text-primary">{code}</span>
                    <span className="line-clamp-2 text-sm leading-snug font-semibold">{name}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{detail}</span>
                <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                />
            </Link>
        </li>
    );
}
