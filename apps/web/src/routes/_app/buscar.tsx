import { environmentManager, noop, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useHydrated, createFileRoute, Link, useMatch } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';

import type { SemesterCalendar } from '#/calendar';
import type { SearchCategory } from '#/lib/search-categories';
import type { UserProfile } from '#/queries/me';

import { ErrorState } from '#/components/ErrorState';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { QueryState } from '#/components/QueryState';
import { SchedulePreview } from '#/components/schedule/SchedulePreview';
import {
    CatalogResults,
    type CatalogCategory,
    catalogQueryOptions
} from '#/components/search/CatalogResults';
import { InternshipSection } from '#/components/search/InternshipSection';
import { PlanningGuide } from '#/components/search/PlanningGuide';
import { RecommendationsSection } from '#/components/search/RecommendationsSection';
import { SearchResults } from '#/components/search/SearchResults';
import { OfferResults, SubjectResults } from '#/components/search/SubjectResults';
import { SearchField } from '#/components/SearchField';
import { TabFilter } from '#/components/TabFilter';
import { useBrasiliaClock } from '#/lib/clock';
import { canAddToSchedule, currentRegularSemester, offerChoices, semesterParam } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import {
    SEARCH_CATEGORIES,
    searchCategoryLabels,
    searchEmptyMessages,
    searchTypes,
    showsSubjects
} from '#/lib/search-categories';
import { loadSearchParams, useSearchState, validateSearch } from '#/lib/search-params';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { loadPersonal, loadQuery, stillComing } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import {
    classroomHistory,
    recommendationsQueryOptions,
    showRecommendations
} from '#/queries/recommendations';
import { offerSearchQueryOptions } from '#/queries/search';
import { settingsStore } from '#/queries/settings';
import { useCompletedSubjects } from '#/queries/settings';
import {
    takenCodes,
    currentCurriculumPeriod,
    SEARCH_MAX_LENGTH,
    SEARCH_MIN_LENGTH,
    offerSemestersQueryOptions,
    searchText,
    subjectsQueryOptions
} from '#/queries/subjects';

type SearchView =
    | { kind: 'internships'; text: string }
    | { kind: 'offer' }
    | { kind: 'recommendations' }
    | { kind: 'catalog'; category: CatalogCategory }
    | { kind: 'search'; text: string }
    | { kind: 'unit'; unit: string };

/** Sem texto, as abas com matérias mostram as recomendações ou a unidade do aluno, e as demais o catálogo. */
function searchView(
    category: SearchCategory,
    q: string,
    text: string | null,
    user: UserProfile | null
): SearchView | null {
    const subjects = showsSubjects(category);
    if (category === 'internships') return { kind: 'internships', text: text ?? '' };
    if (subjects && showRecommendations(user, { q })) return { kind: 'recommendations' };
    if (text) return { kind: 'search', text };
    if (category === 'courses' || category === 'professors') return { kind: 'catalog', category };
    if (subjects && !user?.unit?.code && !q.trim()) return { kind: 'offer' };
    const unit = user?.unit?.code;
    return subjects && unit ? { kind: 'unit', unit } : null;
}

/** Semestre exibido (o escolhido com oferta, ou próximo se publicado, ou o atual) e o parâmetro da API. */
function offerSemester(
    available: string[],
    picked: string | null,
    custom?: Record<string, SemesterCalendar>,
    today = nowInBrasilia().date
) {
    const { choices, resolve, defaultSemester } = offerChoices(available, today, custom);
    const selected = resolve(picked);
    return { choices, selected, defaultSemester, param: semesterParam(selected, available) };
}

export const Route = createFileRoute('/_app/buscar')({
    head: () => ({ meta: [{ title: 'Buscar | Followw' }] }),
    validateSearch,
    // O componente consulta após o debounce; o loader só pré-carrega ao entrar na página.
    shouldReload: ({ cause }) => cause !== 'stay',
    loader: async ({ context: { queryClient }, location }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        const { q, category, semester } = loadSearchParams(location.searchStr);
        const view = searchView(category, q, searchText(q), user);
        // no servidor a lista de semestres está ao lado, e a busca já sai no semestre certo; no
        // navegador ela não segura a página: usa a salva, e o componente atualiza
        const offer: string[] | undefined = environmentManager.isServer()
            ? await loadQuery(queryClient, offerSemestersQueryOptions).catch(() => undefined)
            : queryClient.getQueryData(offerSemestersQueryOptions.queryKey);
        const now = nowInBrasilia();
        const apiSemester = offerSemester(offer ?? [], semester, undefined, now.date).param;
        const savedSettings = user ? settingsStore(user.registration).getSnapshot() : undefined;
        const pending = Promise.all([
            showsSubjects(category) && user && loadPersonal(queryClient, allClassroomsQueryOptions),
            view?.kind === 'recommendations' &&
                user &&
                queryClient.getQueryData(allClassroomsQueryOptions.queryKey) &&
                loadPersonal(
                    queryClient,
                    recommendationsQueryOptions(
                        [
                            ...new Set([
                                ...(savedSettings?.completedSubjects ?? []),
                                ...(savedSettings?.transcriptSubjects ?? [])
                            ])
                        ].toSorted(),
                        classroomHistory(
                            queryClient.getQueryData(allClassroomsQueryOptions.queryKey)
                        ),
                        apiSemester
                    )
                ),
            view?.kind === 'search' &&
                loadQuery(
                    queryClient,
                    offerSearchQueryOptions(view.text, searchTypes[category], apiSemester)
                ).catch(noop),
            view?.kind === 'catalog' &&
                (view.category === 'courses'
                    ? loadQuery(queryClient, catalogQueryOptions.courses)
                    : loadQuery(queryClient, catalogQueryOptions.professors)
                ).catch(noop),
            view?.kind === 'unit' &&
                loadQuery(
                    queryClient,
                    subjectsQueryOptions(
                        apiSemester
                            ? { unit: view.unit, semester: apiSemester }
                            : { unit: view.unit }
                    )
                ).catch(noop)
        ]);
        if (environmentManager.isServer()) await pending;
        else pending.catch(noop);
        return { now };
    },
    staticData: {
        header: () => (
            <HeaderBar actions={<BuscarSemesterSelect />}>
                <HeaderTitle>Buscar</HeaderTitle>
            </HeaderBar>
        )
    },
    errorComponent: ErrorState,
    component: BuscarPage
});

function useSearchDate() {
    const now = useMatch({
        from: '/_app/buscar',
        shouldThrow: false,
        select: (match) => match.loaderData?.now
    });
    return useBrasiliaClock(now).date;
}

function BuscarSemesterSelect() {
    const [{ semester }, setSearch] = useSearchState();
    const { calendar } = useAppConfig();
    const { data: offer } = useQuery(offerSemestersQueryOptions);
    const { choices, selected, defaultSemester } = offerSemester(
        offer ?? [],
        semester,
        calendar,
        useSearchDate()
    );
    const hydrated = useHydrated();
    const labels = { next: 'Próximo', current: 'Atual', vacation: 'Férias' };

    // a oferta pode chegar antes de a página hidratar; o SSR não a tem
    if (!hydrated || !choices.some((choice) => choice.available) || !selected) return null;

    return (
        <select
            aria-label="Semestre da oferta"
            value={selected}
            onChange={(event) => {
                const nextValue = event.target.value;
                void setSearch({
                    semester: nextValue === defaultSemester ? null : nextValue
                });
            }}
            className="h-9 shrink-0 rounded-xl border border-border bg-card px-2.5 text-xs font-semibold text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
            {choices.map((choice) => (
                <option key={choice.semester} value={choice.semester} disabled={!choice.available}>
                    {`${choice.semester} · ${labels[choice.kind]}${choice.available ? '' : ' · oferta não coletada'}`}
                </option>
            ))}
        </select>
    );
}

function BuscarPage() {
    const hydrated = useHydrated();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const [{ q, category, semester }, setSearch] = useSearchState();
    const subjects = showsSubjects(category);
    const { calendar, allowCurrentSchedule } = useAppConfig();
    const today = useSearchDate();
    const semesters = useQuery(offerSemestersQueryOptions);
    const offer = semesters.data;
    const { choices, selected } = offerSemester(offer ?? [], semester, calendar, today);
    const canPlanSelected = selected
        ? canAddToSchedule(selected, {
              today,
              allowCurrentOutsideEnrollment: allowCurrentSchedule,
              custom: calendar
          })
        : false;
    const currentPeriod = currentCurriculumPeriod(
        user?.entry_semester,
        currentRegularSemester(today, calendar)
    );
    // Texto aplicado após o debounce de 300 ms; inválido mantém o anterior.
    const [text, setText] = useState(() => searchText(q));
    useEffect(() => {
        const timer = setTimeout(() => setText((previous) => searchText(q, previous)), 300);
        return () => clearTimeout(timer);
    }, [q]);
    const view = searchView(category, q, text, user);
    const { data: history } = useQuery({
        ...allClassroomsQueryOptions,
        enabled: subjects && Boolean(user)
    });
    const { codes: manual } = useCompletedSubjects();
    // as marcadas como concluídas no fluxo também contam como cursadas
    const taken = useMemo(
        () => (history ? new Set([...takenCodes(history), ...manual]) : null),
        [history, manual]
    );
    if (user && !hydrated) return <LoadingText>Carregando oferta...</LoadingText>;
    return (
        <div className="flex flex-col gap-5">
            <SearchField
                value={q}
                onChange={(event) => {
                    const value = event.target.value.slice(0, SEARCH_MAX_LENGTH);
                    void setSearch({ q: value.trim() ? value : null });
                }}
                maxLength={SEARCH_MAX_LENGTH}
                placeholder="Busque por matéria, curso, professor ou estágio..."
                aria-label="Busque por matéria, curso ou professor"
            />
            <div className="-my-2">
                <TabFilter
                    label="Categoria da busca"
                    value={category}
                    options={SEARCH_CATEGORIES}
                    labels={searchCategoryLabels}
                    onChange={(value) => void setSearch({ category: value })}
                />
            </div>
            <SchedulePreview />
            <div aria-live="polite" className="flex flex-col gap-5 pb-8">
                {subjects && offer !== undefined && !choices.some((choice) => choice.available) && (
                    <p className="text-sm text-muted-foreground">
                        A oferta do semestre atual e do próximo ainda não foi coletada. Os
                        resultados de turmas serão exibidos após a atualização do catálogo.
                    </p>
                )}
                {view?.kind === 'internships' && <InternshipSection text={view.text} />}
                {!view && (
                    <p className="py-8 text-center text-sm text-muted-foreground">{`Digite de ${SEARCH_MIN_LENGTH} a ${SEARCH_MAX_LENGTH} caracteres do nome, código da matéria, curso ou professor para ver os resultados.`}</p>
                )}
                {subjects && !user && text && (
                    <p className="text-sm text-muted-foreground">
                        <Link className="font-bold text-primary hover:underline" to="/login">
                            Entre na sua conta
                        </Link>{' '}
                        para visualizar seu fluxo.
                    </p>
                )}
                {view?.kind === 'recommendations' && (
                    <>
                        <PlanningGuide
                            choices={choices}
                            selected={selected}
                            canPlan={canPlanSelected}
                            customCalendar={calendar}
                        />
                        <RecommendationsSection
                            currentPeriod={currentPeriod}
                            taken={taken}
                            semester={selected}
                        />
                    </>
                )}
                {/* sem saber o semestre, a busca responderia por outro e trocaria tudo em seguida */}
                {view?.kind === 'search' && subjects && stillComing(semesters) && (
                    <LoadingText className="justify-center">Buscando...</LoadingText>
                )}
                {view?.kind === 'search' && !(subjects && stillComing(semesters)) && (
                    <SearchResults
                        key={`${category}:${selected ?? ''}`}
                        text={view.text}
                        types={searchTypes[category]}
                        empty={searchEmptyMessages[category]}
                        currentPeriod={currentPeriod}
                        taken={taken}
                        semester={selected}
                        onShowCategory={
                            category === 'all'
                                ? (value) => void setSearch({ category: value })
                                : undefined
                        }
                    >
                        {category === 'all' && <InternshipSection text={view.text} />}
                    </SearchResults>
                )}
                {view?.kind === 'catalog' && (
                    <CatalogResults category={view.category} semester={selected} />
                )}
                {(view?.kind === 'offer' ||
                    view?.kind === 'recommendations' ||
                    (view?.kind === 'unit' && selected.endsWith('.4'))) && (
                    <QueryState
                        query={semesters}
                        loading="Carregando oferta..."
                        error="Não foi possível consultar os semestres."
                        stale="Exibindo os semestres salvos."
                    >
                        {(available) =>
                            available.includes(selected) ? (
                                <OfferResults
                                    key={selected}
                                    semester={selected}
                                    currentPeriod={currentPeriod}
                                    taken={taken}
                                />
                            ) : null
                        }
                    </QueryState>
                )}
                {view?.kind === 'unit' && !selected.endsWith('.4') && (
                    <SubjectResults
                        unit={view.unit}
                        currentPeriod={currentPeriod}
                        taken={taken}
                        semester={selected}
                    />
                )}
            </div>
        </div>
    );
}
