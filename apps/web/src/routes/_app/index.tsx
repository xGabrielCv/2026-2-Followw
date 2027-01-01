import { noop, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useHydrated } from '@tanstack/react-router';
import { Suspense } from 'react';

import { getNoClassReason } from '#/calendar';
import { ErrorState } from '#/components/ErrorState';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { DayAgenda } from '#/components/home/DayAgenda';
import { DaySummary } from '#/components/home/DaySummary';
import { HomeCardPlaceholder } from '#/components/home/HomeCardPlaceholder';
import { HomeInsights } from '#/components/home/HomeInsights';
import { NewsFrame, NewsLoading } from '#/components/home/NewsFrame';
import { PublicInfoSection } from '#/components/home/PublicInfoSection';
import { RemindersSection } from '#/components/home/RemindersSection';
import { late, MissingPart, Nothing } from '#/components/late';
import { LatePart } from '#/components/LatePart';
import { usePageState } from '#/components/PageState';
import { useAgenda } from '#/components/schedule/useAgenda';
import { academicEventsOn, entriesOn } from '#/lib/agenda';
import { useBrasiliaClock } from '#/lib/clock';
import { loadConfig, resolveEntryRedirect } from '#/lib/entry';
import { dayOverview, nowInBrasilia } from '#/lib/schedule';
import { publicPageHead } from '#/lib/seo';
import { useRestaurantSettings } from '#/lib/use-restaurant-settings';
import { useSummerCountdown } from '#/lib/use-summer-countdown';
import { useAgendaEntries } from '#/queries/agenda';
import { useAppConfig } from '#/queries/app-config';
import { classroomsQueryOptions } from '#/queries/classrooms';
import { loadPersonal, loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { campusOf, menuQueryOptions, useMenuPreview } from '#/queries/restaurant';

// o Wrapped é um módulo à parte: a Início não espera por ele para abrir
const RecapHomeCard = late(
    () => import('#/components/home/RecapHomeCard').then((module) => module.RecapHomeCard),
    Nothing
);
const WrappedHomeCard = late(
    () => import('#/components/home/WrappedHomeCard').then((module) => module.WrappedHomeCard),
    Nothing
);
const WrappedGuestCard = late(
    () => import('#/components/home/WrappedGuestCard').then((module) => module.WrappedGuestCard),
    Nothing
);
const LatestNewsSection = late(
    () => import('#/components/home/LatestNewsSection').then((module) => module.LatestNewsSection),
    MissingPart
);

const WEEKDAYS = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado'
];

export const Route = createFileRoute('/_app/')({
    beforeLoad: async ({ context: { queryClient }, location, preload }) => {
        const target = await resolveEntryRedirect({
            queryClient,
            pathname: location.pathname,
            searchStr: location.searchStr,
            preload
        });
        if (target) throw redirect({ to: target, replace: true });
    },
    head: () => ({
        ...publicPageHead({
            path: '/',
            title: 'Followw — SIGAA UnB e cardápio do RU',
            description:
                'Acompanhe suas turmas, horários e postagens do SIGAA, consulte o cardápio do RU e muito mais.'
        }),
        scripts: [
            {
                type: 'application/ld+json',
                children: JSON.stringify({
                    '@context': 'https://schema.org',
                    '@type': 'WebSite',
                    name: 'Followw',
                    alternateName: 'Followw UnB',
                    url: 'https://followw.app/'
                })
            }
        ]
    }),
    loader: async ({ context: { queryClient } }) => {
        const now = nowInBrasilia();
        const [user, config] = await Promise.all([
            loadQuery(queryClient, meQueryOptions),
            loadConfig(queryClient)
        ]);
        const hidden = config?.entry?.home_hidden ?? [];
        await Promise.all([
            !hidden.includes('ru') &&
                loadQuery(queryClient, menuQueryOptions({ date: now.date, user })).catch(noop),
            user && loadPersonal(queryClient, classroomsQueryOptions)
        ]);
        return { now, hidden, restaurant: config?.restaurant };
    },
    staticData: { header: HomeHeader, wide: true },
    errorComponent: ErrorState,
    component: HomePage
});

function useNow() {
    // sem loaderData quando a rota falha, e o header ainda renderiza
    const loaded = Route.useLoaderData({ select: (data) => data?.now });
    return useBrasiliaClock(loaded);
}

/** O que o painel escondeu: o servidor já manda a tela sem isso, e a mudança vale na hora. */
function useHiddenSections() {
    const loaded = Route.useLoaderData({ select: (data) => data?.hidden });
    const { entry } = useAppConfig();
    return new Set(entry?.home_hidden ?? loaded);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function useSelectedDay() {
    const now = useNow();
    const [picked, setPicked] = usePageState('date', null);
    const date = typeof picked === 'string' && DATE.test(picked) ? picked : now.date;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const isToday = date === now.date;
    const label = isToday ? 'Hoje' : WEEKDAYS[weekday];
    const select = (next: string) => setPicked(next === now.date ? null : next);
    return { now, date, weekday, isToday, label, select };
}

function HomeHeader() {
    const { label } = useSelectedDay();
    return (
        <HeaderBar>
            <HeaderTitle>{label}</HeaderTitle>
        </HeaderBar>
    );
}

function HomePage() {
    const { now, date, isToday, label, select } = useSelectedDay();
    const hidden = useHiddenSections();

    const { data: user } = useSuspenseQuery(meQueryOptions);
    const classroomsQuery = useQuery({
        ...classroomsQueryOptions,
        enabled: Boolean(user)
    });
    // o cache salvo pode voltar antes de esta parte hidratar; o servidor nunca traz as turmas
    const saved = useHydrated() ? classroomsQuery.data : undefined;
    const classrooms = saved ?? [];
    const restaurant = useRestaurantSettings(
        Route.useLoaderData({ select: (data) => data?.restaurant })
    );
    const menu = useMenuPreview({
        campus: campusOf(user?.unit?.code),
        date,
        now,
        settings: restaurant,
        enabled: !hidden.has('ru')
    });
    const { entries } = useAgendaEntries(Boolean(user && classrooms.length));

    const countSummer = useSummerCountdown(now.date, Boolean(user));
    const agendaOf = useAgenda(classrooms);
    const noClassReason = getNoClassReason(date);
    const { classes, preview, colorOf } = agendaOf(date, isToday ? now.time : undefined);

    const overview = dayOverview(classes, isToday ? now.time : undefined);
    // RU, semestre e desempenho: à direita no computador, no fim da página no celular
    const side = (
        <>
            {!hidden.has('ru') && (
                <PublicInfoSection
                    campus={campusOf(user?.unit?.code)}
                    menus={menu.menus}
                    date={date}
                    now={now}
                    settings={restaurant}
                    isLoading={menu.isLoading}
                    isLoadingError={menu.isLoadingError}
                    day={label}
                />
            )}
            <HomeInsights
                date={now.date}
                user={user}
                classrooms={saved}
                countSummer={countSummer}
                hidden={hidden}
            />
        </>
    );

    return (
        <div className="flex flex-col gap-6 desk:grid desk:grid-cols-[minmax(0,1fr)_22rem] desk:items-start desk:gap-8">
            <div className="flex min-w-0 flex-col gap-6">
                {user ? (
                    <LatePart placeholder={<HomeCardPlaceholder />}>
                        <WrappedHomeCard />
                        <RecapHomeCard />
                    </LatePart>
                ) : (
                    <Suspense fallback={null}>
                        <WrappedGuestCard />
                    </Suspense>
                )}
                {user && !hidden.has('noticias') && (
                    <LatePart
                        placeholder={
                            <NewsFrame>
                                <NewsLoading />
                            </NewsFrame>
                        }
                    >
                        <LatestNewsSection registration={user.registration} />
                    </LatePart>
                )}
                <DayAgenda
                    date={date}
                    today={now.date}
                    onSelect={select}
                    loggedIn={Boolean(user)}
                    noClassReason={noClassReason}
                    isLoadingError={classroomsQuery.isLoadingError}
                    onRetry={() => void classroomsQuery.refetch()}
                    classes={classes}
                    preview={preview}
                    entries={entriesOn(entries, date)}
                    academic={academicEventsOn(date)}
                    colorOf={colorOf}
                />
                {user && classes.length > 0 && <DaySummary overview={overview} isToday={isToday} />}
                {!hidden.has('lembretes') && (
                    <RemindersSection entries={entries} today={now.date} />
                )}
            </div>
            <aside aria-label="Resumo" className="flex flex-col gap-6">
                {side}
            </aside>
        </div>
    );
}
