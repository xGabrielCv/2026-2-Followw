import type { Day } from '#/lib/schedule';
import type { AppConfig } from '#/queries/app-config';
import type { Campus, DailyMenu, MenuSection } from '#/queries/restaurant';

import { daysFrom, formatRelativeDays } from '#/lib/classroom-details';
import { currentAndNext, nextDays, weekDays } from '#/lib/schedule';

export type RestaurantSettings = NonNullable<AppConfig['restaurant']>;
export type Closure = RestaurantSettings['closures'][number];

export const MEALS = [
    { key: 'breakfast', label: 'Café da manhã' },
    { key: 'lunch', label: 'Almoço' },
    { key: 'dinner', label: 'Jantar' }
] as const;

export type MealKey = (typeof MEALS)[number]['key'];

const ALL_MEALS: MealKey[] = ['breakfast', 'lunch', 'dinner'];
const DAY_MEALS: MealKey[] = ['breakfast', 'lunch'];
const EVERY_DAY = { weekdays: ALL_MEALS, saturday: ALL_MEALS, sunday: ALL_MEALS };

/** Até a configuração do painel chegar: o publicado em https://ru.unb.br/unidades/. */
export const DEFAULT_RESTAURANT: RestaurantSettings = {
    times: {
        breakfast: { start: '07:00', end: '09:30' },
        lunch: { start: '11:00', end: '14:30' },
        dinner: { start: '17:00', end: '19:30' }
    },
    group_2: { breakfast: 200, lunch: 450, dinner: 450 },
    group_4: { breakfast: 150, lunch: 250, dinner: 250 },
    low_balance: true,
    campuses: {
        Darcy: EVERY_DAY,
        Gama: { weekdays: ALL_MEALS, saturday: [], sunday: [] },
        Ceilandia: { weekdays: ALL_MEALS, saturday: DAY_MEALS, sunday: [] },
        Planaltina: EVERY_DAY,
        Fazenda: { weekdays: DAY_MEALS, saturday: [], sunday: [] }
    },
    closures: []
};

export const mealTimes = (settings = DEFAULT_RESTAURANT) =>
    MEALS.map((meal) => Object.assign({}, meal, settings.times[meal.key]));

export function currentOrNextMeal(now: Day & { time: string }, settings = DEFAULT_RESTAURANT) {
    const meals = mealTimes(settings);
    const { current, next } = currentAndNext(meals, now.time);
    return {
        meal: current ?? next ?? meals[0],
        date: current || next ? now.date : nextDays(now.date, 2)[1].date
    };
}

const menuDayFormat = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC'
});

/** `hoje`, `ontem` e `amanhã`; os demais dias como `qua., 05/11`. */
export function formatMenuDay(date: string, today: string) {
    const days = daysFrom(today, date);
    if (Math.abs(days) <= 1) return formatRelativeDays(days);
    return menuDayFormat.format(new Date(`${date}T00:00:00Z`));
}

export function insufficientMealBalance(
    balance: string | null | undefined,
    group: number | null | undefined,
    now: Day & { time: string },
    settings = DEFAULT_RESTAURANT
) {
    if (!settings.low_balance) return null;
    if (balance == null || balance.trim() === '' || (group !== 2 && group !== 4)) return null;
    const { meal } = currentOrNextMeal(now, settings);
    const price = settings[group === 2 ? 'group_2' : 'group_4'][meal.key];
    const balanceInCents = Math.round(Number(balance) * 100);
    if (!Number.isFinite(balanceInCents) || balanceInCents >= price) return null;
    return { meal, price: price / 100, shortfall: (price - balanceInCents) / 100 };
}

export function cardIsExpired(validUntil: string, date: string): boolean {
    // O SIGAA informa mês/ano; a API representa o mês pelo dia 1.
    return validUntil.slice(0, 7) < date.slice(0, 7);
}

type SectionKey = NonNullable<MenuSection['key']>;

const HIGHLIGHTS: { key: SectionKey; alternatives: SectionKey[] }[] = [
    { key: 'main_dish', alternatives: ['main_dish_vegetarian', 'main_dish_vegan'] },
    { key: 'complement', alternatives: ['complement_vegetarian', 'complement_vegan'] }
];

// Separa o prato principal (ou complemento, no café) e suas opções vegetarianas do resto.
export function highlightMenu(sections: MenuSection[]) {
    for (const { key, alternatives } of HIGHLIGHTS) {
        const main = sections.find((section) => section.key === key);
        if (!main) continue;
        const grouped = new Set([key, ...alternatives]);
        return {
            main,
            alternatives: sections.filter((s) => s.key && alternatives.includes(s.key)),
            others: sections.filter((s) => !s.key || !grouped.has(s.key))
        };
    }
    return { main: null, alternatives: [], others: sections };
}

// Junta as saladas 1 e 2 num bloco só, na posição da primeira.
export function groupSalads(sections: MenuSection[]): MenuSection[] {
    const salads = sections.filter((s) => s.key === 'salad_1' || s.key === 'salad_2');
    if (salads.length < 2) return sections;
    const grouped: MenuSection = {
        key: 'salad_1',
        name: 'Saladas',
        items: salads.flatMap((s) => s.items)
    };
    return sections.flatMap((s) => (s === salads[0] ? [grouped] : salads.includes(s) ? [] : [s]));
}

const SECTION_RENAMES: Record<string, string> = { 'Bebida (refresco de)': 'Refresco sabor' };

export const renameSections = (sections: MenuSection[]): MenuSection[] =>
    sections.map((s) => (s.name in SECTION_RENAMES ? { ...s, name: SECTION_RENAMES[s.name] } : s));

export function mainMenuDish(sections: MenuSection[] | null | undefined) {
    if (!sections?.length) return undefined;
    const section = highlightMenu(sections).main ?? sections[0];
    return section.items.join(', ') || undefined;
}

// Hoje, só a refeição atual ou a próxima (a mesma do padrão do /ru); outros dias, todas.
export function previewMenuMeals(
    menus: readonly DailyMenu[],
    date: string,
    now: Day & { time: string },
    campus: Campus,
    settings = DEFAULT_RESTAURANT
) {
    const next = date === now.date ? currentOrNextMeal(now, settings) : undefined;
    const day = next?.date ?? date;
    const closed = closureOn(campus, day, settings);
    const menu = closed ? undefined : menus.find((item) => item.date === day);
    return (next ? [next.meal] : mealTimes(settings)).map((meal) =>
        Object.assign({ date: day, dish: mainMenuDish(menu?.[meal.key]) }, meal)
    );
}

export type EmptyMenuReason =
    | 'closure'
    | 'campus_closed'
    | 'meal_not_offered'
    | 'closed_day'
    | 'meal_unavailable'
    | 'unpublished';

type DayKind = 'weekdays' | 'saturday' | 'sunday';

function dayKind(date: string): DayKind {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (weekday === 0) return 'sunday';
    return weekday === 6 ? 'saturday' : 'weekdays';
}

/** O fechamento marcado no painel (recesso, obra) que pega este dia. */
export function closureOn(
    campus: Campus,
    date: string,
    settings = DEFAULT_RESTAURANT
): Closure | undefined {
    return settings.closures.find(
        (item) =>
            (item.campus === 'todos' || item.campus === campus) &&
            item.starts <= date &&
            date <= item.ends
    );
}

export function offeredMeals(
    campus: Campus,
    date: string,
    settings = DEFAULT_RESTAURANT
): readonly MealKey[] {
    if (closureOn(campus, date, settings)) return [];
    return settings.campuses[campus]?.[dayKind(date)] ?? [];
}

export function hasAnyMeal(menu: DailyMenu | undefined): boolean {
    if (!menu) return false;
    return Boolean(menu.breakfast?.length || menu.lunch?.length || menu.dinner?.length);
}

/** Por que não há pratos. Sem `meal`, vale para o dia inteiro. */
export function emptyMenuReason(
    menu: DailyMenu | undefined,
    campus: Campus,
    date: string,
    meal?: MealKey,
    settings = DEFAULT_RESTAURANT
): EmptyMenuReason {
    if (closureOn(campus, date, settings)) return 'closure';
    const offered = offeredMeals(campus, date, settings);
    if (offered.length === 0) return 'campus_closed';
    if (meal && !offered.includes(meal)) return 'meal_not_offered';
    if (!menu) return 'unpublished';
    return meal && hasAnyMeal(menu) ? 'meal_unavailable' : 'closed_day';
}

const KIND_LABELS: Record<DayKind, string> = {
    weekdays: 'em dias de semana',
    saturday: 'aos sábados',
    sunday: 'aos domingos'
};

/** Em que dias falta: "aos sábados", "aos fins de semana"; nada se falta todo dia. */
function missingDays(
    campus: Campus,
    date: string,
    missing: (meals: readonly MealKey[]) => boolean,
    settings: RestaurantSettings
): string | undefined {
    const days = settings.campuses[campus];
    const kind = dayKind(date);
    const absent = (item: DayKind) => missing(days?.[item] ?? []);
    if (absent('weekdays') && absent('saturday') && absent('sunday')) return undefined;
    if (kind !== 'weekdays' && absent('saturday') && absent('sunday')) return 'aos fins de semana';
    return KIND_LABELS[kind];
}

const shortDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** O motivo em palavras. Sem `meal`, fala do dia inteiro. */
export function emptyMenuText(
    reason: EmptyMenuReason,
    campus: Campus,
    date: string,
    meal?: { key: MealKey; label: string },
    settings = DEFAULT_RESTAURANT
): { title: string; description: string } {
    const name = meal?.label.toLowerCase() ?? 'refeições';
    switch (reason) {
        case 'closure': {
            const closure = closureOn(campus, date, settings);
            const period = !closure
                ? 'nesta data'
                : closure.starts === closure.ends
                  ? `em ${shortDay(closure.starts)}`
                  : `de ${shortDay(closure.starts)} a ${shortDay(closure.ends)}`;
            return {
                title: 'RU fechado',
                description: [`Sem atendimento ${period}.`, closure?.message]
                    .filter(Boolean)
                    .join(' ')
            };
        }
        case 'campus_closed': {
            const when = missingDays(campus, date, (meals) => meals.length === 0, settings);
            return {
                title: `Sem refeições ${when ?? 'neste campus'}`,
                description: when
                    ? `Este campus não abre ${when}.`
                    : 'Este campus não tem atendimento.'
            };
        }
        case 'meal_not_offered': {
            const when =
                meal &&
                missingDays(
                    campus,
                    date,
                    // dia fechado não conta: ali falta tudo, e não só esta refeição
                    (meals) => meals.length > 0 && !meals.includes(meal.key),
                    settings
                );
            const everywhere =
                meal &&
                Object.values(settings.campuses[campus] ?? {}).every(
                    (meals) => !meals.includes(meal.key)
                );
            return {
                title: `Sem ${name} ${everywhere ? 'neste campus' : (when ?? 'neste dia')}`,
                description: `Este campus não oferece ${name}${everywhere || !when ? '' : ` ${when}`}.`
            };
        }
        case 'closed_day':
            return {
                title: 'Sem refeições neste dia',
                description: 'Este campus não tem atendimento nesta data.'
            };
        case 'meal_unavailable':
            return {
                title: `Sem ${name} neste dia`,
                description: `Este campus não oferece ${name} nesta data.`
            };
        default:
            return {
                title: 'Cardápio não publicado',
                description: `Ainda não há pratos divulgados para ${meal ? 'esta refeição' : 'este dia'}.`
            };
    }
}

const MEAL_FALLBACK_ORDER: readonly MealKey[] = ['lunch', 'breakfast', 'dinner'];

function pickTargetMenu(
    menus: readonly DailyMenu[],
    selectedDate: string,
    today: string,
    campus: Campus,
    settings: RestaurantSettings
): { date: string; menu?: DailyMenu } | null {
    const serves = (menu: DailyMenu) => hasAnyMeal(menu) && !closureOn(campus, menu.date, settings);
    const todayMenu = menus.find((menu) => menu.date === today);
    if (todayMenu && serves(todayMenu)) return { date: today, menu: todayMenu };

    const sameWeek = weekDays(selectedDate, 7)[0].date === weekDays(today, 7)[0].date;
    if (!todayMenu && !sameWeek && offeredMeals(campus, today, settings).length > 0) {
        return { date: today };
    }

    const available = menus.filter(serves);
    if (available.length === 0) return null;

    const nearest = available.reduce((best, candidate) => {
        const diff =
            Math.abs(daysFrom(today, candidate.date)) - Math.abs(daysFrom(today, best.date));
        if (diff !== 0) return diff < 0 ? candidate : best;
        return candidate.date > best.date ? candidate : best;
    });
    return { date: nearest.date, menu: nearest };
}

export function fallbackMenuSelection(
    weekMenus: readonly DailyMenu[] | undefined,
    selectedDate: string,
    defaults: { date: string; meal: MealKey },
    campus: Campus,
    settings = DEFAULT_RESTAURANT
): { date: string; meal: MealKey } | null {
    const target = pickTargetMenu(weekMenus ?? [], selectedDate, defaults.date, campus, settings);
    if (!target || target.date === selectedDate) return null;

    const offered = offeredMeals(campus, target.date, settings);
    const preferred = defaults.meal;
    const meal = target.menu
        ? target.menu[preferred]?.length
            ? preferred
            : (MEAL_FALLBACK_ORDER.find((key) => Boolean(target.menu?.[key]?.length)) ?? preferred)
        : offered.includes(preferred)
          ? preferred
          : (MEAL_FALLBACK_ORDER.find((key) => offered.includes(key)) ?? preferred);
    return { date: target.date, meal };
}
