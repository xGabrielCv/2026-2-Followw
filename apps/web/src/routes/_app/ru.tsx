import { environmentManager, noop, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useLocation, useNavigate } from '@tanstack/react-router';
import {
    CalendarOff,
    ChevronLeft,
    ChevronRight,
    Coffee,
    Leaf,
    Soup,
    UtensilsCrossed
} from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { useCallback, useSyncExternalStore } from 'react';

import type { EmptyMenuReason, RestaurantSettings } from '#/lib/restaurant';
import type { RestaurantSelection } from '#/lib/restaurant-share';
import type { DailyMenu, MenuSection } from '#/queries/restaurant';

import { ErrorState } from '#/components/ErrorState';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { late, MissingPart } from '#/components/late';
import { LatePart } from '#/components/LatePart';
import { LoadingText } from '#/components/LoadingText';
import { AccountPlaceholder } from '#/components/ru/AccountPlaceholder';
import { ALTERNATIVES } from '#/components/ru/menu-icons';
import { ShareButton } from '#/components/ShareButton';
import { Button } from '#/components/ui/button';
import { Card, CardContent } from '#/components/ui/card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '#/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '#/components/ui/tabs';
import { WeekDayPicker } from '#/components/WeekDayPicker';
import { loadConfig } from '#/lib/entry';
import { useFailureMessage } from '#/lib/online';
import {
    currentOrNextMeal,
    closureOn,
    emptyMenuReason,
    emptyMenuText,
    fallbackMenuSelection,
    formatMenuDay,
    groupSalads,
    highlightMenu,
    MEALS as MEAL_LABELS,
    renameSections
} from '#/lib/restaurant';
import {
    loadRestaurantSearch,
    restaurantPageHead,
    restaurantSearchParsers,
    restaurantSelection,
    restaurantSharePath,
    validateRestaurantSearch
} from '#/lib/restaurant-share';
import { addDays, nowInBrasilia, weekDays } from '#/lib/schedule';
import { useRestaurantSettings } from '#/lib/use-restaurant-settings';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import {
    CAMPUS_LABELS,
    CAMPUS_OPTIONS,
    campusOf,
    menuQueryOptions,
    weeklyMenuQueryOptions
} from '#/queries/restaurant';

const RestaurantAccount = late(
    () => import('#/components/ru/RestaurantAccount').then((module) => module.RestaurantAccount),
    MissingPart
);

const MEAL_ICONS = { breakfast: Coffee, lunch: UtensilsCrossed, dinner: Soup };
const MEALS = MEAL_LABELS.map(({ key, label }) => ({ key, label, icon: MEAL_ICONS[key] }));

declare module '@tanstack/history' {
    interface HistoryState {
        // pedido da navbar para abrir a carteirinha
        studentCard?: boolean;
    }
}

const subscribe = () => () => {};

export const Route = createFileRoute('/_app/ru')({
    validateSearch: validateRestaurantSearch,
    // Trocar dia, refeição ou campus só muda a URL: o componente consulta o cardápio.
    shouldReload: ({ cause }) => cause !== 'stay',
    loader: async ({ context: { queryClient }, location }) => {
        const now = nowInBrasilia();
        const search = loadRestaurantSearch(location.searchStr);
        const [user, config] = await Promise.all([
            loadQuery(queryClient, meQueryOptions),
            loadConfig(queryClient)
        ]);
        const opening = currentOrNextMeal(now, config?.restaurant);
        const menu = loadQuery(
            queryClient,
            menuQueryOptions({
                date: search.date ?? opening.date,
                campus: search.campus ?? undefined,
                user
            })
        ).catch(noop);
        if (!user || environmentManager.isServer()) await menu;
        // Só os padrões: a URL guarda apenas o que difere deles.
        return {
            today: now.date,
            defaultDate: opening.date,
            defaultMeal: opening.meal.key,
            defaultCampus: campusOf(user?.unit?.code),
            restaurant: config?.restaurant
        };
    },
    head: ({ loaderData, match }) =>
        restaurantPageHead(
            {
                date: match?.search.date ?? loaderData?.defaultDate ?? restaurantSelection({}).date,
                meal: match?.search.meal ?? loaderData?.defaultMeal ?? restaurantSelection({}).meal,
                campus: match?.search.campus ?? loaderData?.defaultCampus ?? 'Darcy'
            },
            Boolean(match?.search.date || match?.search.meal || match?.search.campus),
            loaderData?.restaurant
        ),
    staticData: { header: RUHeader, wide: true },
    errorComponent: ErrorState,
    component: RUPage
});

function RUHeader() {
    const { selection, select } = useMenuSelection();

    return (
        <HeaderBar
            actions={
                <div className="flex min-w-0 items-center gap-2">
                    <CampusPicker
                        campus={selection.campus}
                        onSelect={(campus) => select({ campus })}
                    />
                    <ShareButton
                        title="Cardápio do RU"
                        url={() => restaurantSharePath(selection)}
                    />
                </div>
            }
        >
            <HeaderTitle>Cardápio</HeaderTitle>
        </HeaderBar>
    );
}

function CampusPicker({
    campus,
    onSelect
}: {
    campus: RestaurantSelection['campus'];
    onSelect: (campus: RestaurantSelection['campus']) => void;
}) {
    return (
        <Select
            items={CAMPUS_OPTIONS.map((option) => ({
                value: option,
                label: CAMPUS_LABELS[option]
            }))}
            value={campus}
            onValueChange={(value) => {
                const selected = CAMPUS_OPTIONS.find((option) => option === value);
                if (selected) onSelect(selected);
            }}
        >
            <SelectTrigger
                aria-label="Campus do cardápio"
                title={CAMPUS_LABELS[campus]}
                className="h-9 max-w-33 bg-background min-[360px]:max-w-44 sm:max-w-none"
            >
                {/* no celular o espaço fica para o nome do campus inteiro */}
                <span
                    aria-hidden="true"
                    className="hidden shrink-0 text-xs text-muted-foreground sm:inline"
                >
                    Campus:
                </span>
                <SelectValue className="min-w-0">
                    <span className="truncate">{CAMPUS_LABELS[campus]}</span>
                </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false} className="min-w-52 bg-popover">
                {CAMPUS_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option} className="min-h-9">
                        {CAMPUS_LABELS[option]}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function useMenuSelection() {
    // sem loaderData enquanto a rota carrega ou falha, e o header já renderiza
    const loaded = Route.useLoaderData({ select: (data) => data });
    const { data: user } = useQuery(meQueryOptions);
    const [search, setSearch] = useQueryStates(restaurantSearchParsers, {
        history: 'replace',
        scroll: false
    });
    const hydrated = useSyncExternalStore(
        subscribe,
        () => true,
        () => false
    );
    const settings = useRestaurantSettings(loaded?.restaurant);
    const opening = currentOrNextMeal(nowInBrasilia(), settings);
    const defaultCampus = loaded?.defaultCampus ?? campusOf(user?.unit?.code);
    const defaults: RestaurantSelection =
        loaded && !hydrated
            ? { date: loaded.defaultDate, meal: loaded.defaultMeal, campus: defaultCampus }
            : { date: opening.date, meal: opening.meal.key, campus: defaultCampus };
    const selection: RestaurantSelection = {
        date: search.date ?? defaults.date,
        meal: search.meal ?? defaults.meal,
        campus: search.campus ?? defaults.campus
    };
    // O padrão sai da URL; o link de compartilhamento leva a seleção completa.
    const select = (change: Partial<RestaurantSelection>) => {
        const { date, meal, campus } = { ...selection, ...change };
        void setSearch({
            date: date === defaults.date ? null : date,
            meal: meal === defaults.meal ? null : meal,
            campus: campus === defaults.campus ? null : campus
        });
    };
    return { selection, defaults, select, settings };
}

// O PDF marca alergia só com ícones ao lado do prato: ler pela posição pode errar, e aqui erro é saúde.
const OFFICIAL_MENU_URL = 'https://ru.unb.br/cardapio-refeitorio/';

const CLOSED: ReadonlySet<EmptyMenuReason> = new Set(['closure', 'campus_closed', 'closed_day']);
const OTHER_MEAL: ReadonlySet<EmptyMenuReason> = new Set(['meal_not_offered', 'meal_unavailable']);

function emptyStateContent(
    reason: EmptyMenuReason,
    { campus, date }: Pick<RestaurantSelection, 'campus' | 'date'>,
    meal: (typeof MEALS)[number],
    settings: RestaurantSettings
) {
    return {
        ...emptyMenuText(reason, campus, date, meal, settings),
        icon: CLOSED.has(reason)
            ? CalendarOff
            : OTHER_MEAL.has(reason)
              ? meal.icon
              : UtensilsCrossed,
        // outra refeição do mesmo dia está logo ali, nas abas
        hasAction: !OTHER_MEAL.has(reason)
    };
}

function MenuEmptyState({
    menu,
    weekMenus,
    selectedDate,
    campus,
    defaults,
    meal,
    settings,
    onSelect
}: {
    menu: DailyMenu | undefined;
    weekMenus: readonly DailyMenu[] | undefined;
    selectedDate: string;
    campus: RestaurantSelection['campus'];
    defaults: RestaurantSelection;
    meal: (typeof MEALS)[number];
    settings: RestaurantSettings;
    onSelect: (change: Partial<RestaurantSelection>) => void;
}) {
    const reason = emptyMenuReason(menu, campus, selectedDate, meal.key, settings);
    const {
        icon: Icon,
        title,
        description,
        hasAction
    } = emptyStateContent(reason, { campus, date: selectedDate }, meal, settings);
    const fallback = hasAction
        ? fallbackMenuSelection(weekMenus, selectedDate, defaults, campus, settings)
        : null;

    return (
        <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
            <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                <Icon className="size-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
                <p className="font-semibold text-foreground">{title}</p>
                <p>{description}</p>
            </div>
            {fallback && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSelect(fallback)}
                >
                    {fallback.date === defaults.date
                        ? 'Ver cardápio atual'
                        : 'Ver cardápio disponível'}
                </Button>
            )}
        </div>
    );
}

function RUPage() {
    const { today } = Route.useLoaderData();
    const {
        selection: { date: selectedDate, meal: selectedMeal, campus },
        defaults,
        select,
        settings
    } = useMenuSelection();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const cardRequested = useLocation({ select: (location) => location.state.studentCard });
    const navigate = useNavigate();
    const consumeCardRequest = useCallback(() => {
        void navigate({
            to: '.',
            search: true,
            replace: true,
            state: (previous) => ({ ...previous, studentCard: undefined })
        });
    }, [navigate]);
    const {
        data: weekMenus,
        isPending,
        isLoadingError,
        refetch
    } = useQuery(weeklyMenuQueryOptions({ date: selectedDate, campus }));
    const failureMessage = useFailureMessage('O site do RU não respondeu.');
    const menu = weekMenus?.find((item) => item.date === selectedDate);
    const meal = MEALS.find((item) => item.key === selectedMeal) ?? MEALS[1];
    const time = settings.times[meal.key];
    // fechado no painel vale mais que o cardápio já publicado
    const closed = closureOn(campus, selectedDate, settings);
    const sections = (!closed && menu?.[selectedMeal]) || [];
    // Só esta semana e a próxima; trocar de semana mantém o dia da semana.
    const days = weekDays(selectedDate, 7);
    const firstDay = weekDays(today, 7)[0].date;
    const isNextWeek = days[0].date > firstDay;
    const shiftWeek = (weeks: number) => () => select({ date: addDays(selectedDate, 7 * weeks) });
    const shiftDay = (offset: number) => () => select({ date: addDays(selectedDate, offset) });

    return (
        <>
            <div className="mb-4">
                <WeekDayPicker
                    days={days}
                    selectedDate={selectedDate}
                    onSelect={(day) => select({ date: day.date })}
                    week={{
                        label: isNextWeek ? 'Próxima semana' : 'Esta semana',
                        onPrevious: isNextWeek ? shiftWeek(-1) : undefined,
                        onNext: isNextWeek ? undefined : shiftWeek(1)
                    }}
                />
            </div>
            <div className="desk:grid desk:grid-cols-[minmax(0,1fr)_24rem] desk:items-start desk:gap-8">
                <Tabs
                    value={selectedMeal}
                    onValueChange={(value) => {
                        const selected = MEALS.find((item) => item.key === value);
                        if (selected) select({ meal: selected.key });
                    }}
                >
                    <TabsList
                        className="w-full group-data-horizontal/tabs:h-auto"
                        aria-label="Escolher refeição"
                    >
                        {MEALS.map((item) => (
                            <TabsTrigger
                                key={item.key}
                                value={item.key}
                                className="h-auto flex-col gap-1 py-3 text-xs"
                            >
                                <item.icon className="size-5" aria-hidden="true" />
                                {item.label}
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    <TabsContent value={selectedMeal} className="mt-4">
                        <div className="mb-4 flex items-center justify-between gap-2">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={shiftDay(-1)}
                                disabled={selectedDate <= firstDay}
                                aria-label="Dia anterior"
                            >
                                <ChevronLeft />
                            </Button>
                            <p
                                className="text-xs font-bold text-muted-foreground"
                                aria-live="polite"
                            >
                                {formatMenuDay(selectedDate, today)} · {time.start}–{time.end}
                            </p>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={shiftDay(1)}
                                // só esta semana e a próxima
                                disabled={selectedDate >= addDays(firstDay, 13)}
                                aria-label="Próximo dia"
                            >
                                <ChevronRight />
                            </Button>
                        </div>
                        {sections.length > 0 ? (
                            <>
                                <MealDetails sections={sections} />
                                <p className="mt-3 px-1 text-xs text-muted-foreground">
                                    Tem alergia? Os avisos de cada prato ficam no{' '}
                                    <a
                                        href={OFFICIAL_MENU_URL}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-semibold text-primary underline-offset-4 hover:underline"
                                    >
                                        cardápio oficial
                                    </a>
                                    .
                                </p>
                            </>
                        ) : isPending && !closed ? (
                            <p className="px-1 text-sm text-muted-foreground">
                                <LoadingText>Carregando cardápio...</LoadingText>
                            </p>
                        ) : isLoadingError && !closed ? (
                            <p className="px-1 text-sm text-muted-foreground">
                                {failureMessage}{' '}
                                <Button
                                    variant="link"
                                    size="xs"
                                    onClick={() => refetch()}
                                    className="h-auto p-0"
                                >
                                    Tentar novamente
                                </Button>
                            </p>
                        ) : (
                            <MenuEmptyState
                                menu={menu}
                                weekMenus={weekMenus}
                                selectedDate={selectedDate}
                                campus={campus}
                                defaults={defaults}
                                meal={meal}
                                settings={settings}
                                onSelect={(change) => select(change)}
                            />
                        )}
                    </TabsContent>
                </Tabs>

                {user ? (
                    <LatePart placeholder={<AccountPlaceholder />}>
                        <RestaurantAccount
                            key={user.registration}
                            registration={user.registration}
                            openCard={cardRequested}
                            onCardConsumed={consumeCardRequest}
                        />
                    </LatePart>
                ) : (
                    <Card className="mt-4 desk:mt-0">
                        <CardContent className="text-muted-foreground">
                            <Link to="/login" className="font-bold text-primary hover:underline">
                                Entre com o SIGAA
                            </Link>{' '}
                            para ver seu saldo, extrato e carteirinha do RU.
                        </CardContent>
                    </Card>
                )}
            </div>
        </>
    );
}

function MealDetails({ sections }: { sections: MenuSection[] }) {
    const { main, alternatives, others } = highlightMenu(groupSalads(renameSections(sections)));

    return (
        <div className="flex flex-col gap-2">
            {main && <MealHighlight main={main} alternatives={alternatives} />}
            {others.length > 0 && (
                <Card size="sm">
                    <CardContent>
                        <dl className="divide-y divide-border">
                            {others.map((section) => (
                                <div
                                    key={section.name}
                                    className="flex gap-4 py-3 first:pt-0 last:pb-0"
                                >
                                    <dt className="w-28 shrink-0 pt-0.5 text-xs font-medium text-muted-foreground">
                                        {section.name}
                                    </dt>
                                    <dd className="flex min-w-0 flex-1 flex-col gap-1 text-sm leading-snug font-semibold text-foreground">
                                        {section.items.map((item) => (
                                            <p key={item}>{item}</p>
                                        ))}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </CardContent>
                </Card>
            )}
        </div>
    );
}

function MealHighlight({ main, alternatives }: { main: MenuSection; alternatives: MenuSection[] }) {
    return (
        <section aria-label={main.name}>
            <Card className="bg-primary/5 ring-primary/30">
                <CardContent>
                    <p className="text-xs font-semibold text-primary">{main.name}</p>
                    <div className="mt-1 flex flex-col gap-1">
                        {main.items.map((item) => (
                            <p
                                key={item}
                                className="text-xl leading-tight font-bold tracking-tight"
                            >
                                {item}
                            </p>
                        ))}
                    </div>

                    {alternatives.length > 0 && (
                        <ul className="mt-4 flex flex-col gap-3 border-t border-primary/15 pt-4">
                            {alternatives.map((section) => {
                                const info = section.key ? ALTERNATIVES[section.key] : undefined;
                                const Icon = info?.icon ?? Leaf;
                                return (
                                    <li key={section.name} className="flex items-center gap-3">
                                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                            <Icon className="size-4" aria-hidden="true" />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-xs text-muted-foreground">
                                                {info?.label ?? section.name}
                                            </p>
                                            <p className="text-sm leading-snug font-semibold">
                                                {section.items.join(', ')}
                                            </p>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </CardContent>
            </Card>
        </section>
    );
}
