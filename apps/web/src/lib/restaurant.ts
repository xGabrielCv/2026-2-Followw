import type { Day } from '#/lib/schedule';
import type { Campus, DailyMenu, MenuSection } from '#/queries/restaurant';

import { daysFrom, formatRelativeDays } from '#/lib/classroom-details';
import { currentAndNext, nextDays, weekDays } from '#/lib/schedule';

export const MEAL_TIMES = [
    { key: 'breakfast', label: 'Café da manhã', start: '07:00', end: '09:30' },
    { key: 'lunch', label: 'Almoço', start: '11:00', end: '14:30' },
    { key: 'dinner', label: 'Jantar', start: '17:00', end: '19:30' }
] as const;

export type MealKey = (typeof MEAL_TIMES)[number]['key'];

export function currentOrNextMeal(now: Day & { time: string }) {
    const { current, next } = currentAndNext([...MEAL_TIMES], now.time);
    return {
        meal: current ?? next ?? MEAL_TIMES[0],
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

const MEAL_PRICES_IN_CENTS = {
    2: { breakfast: 200, lunch: 450, dinner: 450 },
    4: { breakfast: 150, lunch: 250, dinner: 250 }
} as const;

export function insufficientMealBalance(
    balance: string | null | undefined,
    group: number | null | undefined,
    now: Day & { time: string }
) {
    if (balance == null || balance.trim() === '' || (group !== 2 && group !== 4)) return null;
    const { meal } = currentOrNextMeal(now);
    const price = MEAL_PRICES_IN_CENTS[group][meal.key];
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
    now: Day & { time: string }
) {
    const next = date === now.date ? currentOrNextMeal(now) : undefined;
    const day = next?.date ?? date;
    const menu = menus.find((item) => item.date === day);
    return (next ? [next.meal] : MEAL_TIMES).map((meal) =>
        Object.assign({ date: day, dish: mainMenuDish(menu?.[meal.key]) }, meal)
    );
}

export type EmptyMenuReason =
    | 'campus_closed'
    | 'meal_not_offered'
    | 'closed_day'
    | 'meal_unavailable'
    | 'unpublished';

const ALL_MEALS: readonly MealKey[] = ['breakfast', 'lunch', 'dinner'];
const DAY_MEALS: readonly MealKey[] = ['breakfast', 'lunch'];

// Horários oficiais de https://ru.unb.br/unidades/ (0 = domingo ... 6 = sábado).
export function offeredMeals(campus: Campus, date: string): readonly MealKey[] {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (campus === 'Ceilandia') {
        if (weekday === 0) return [];
        return weekday === 6 ? DAY_MEALS : ALL_MEALS;
    }
    if (campus === 'Gama') return weekday === 0 || weekday === 6 ? [] : ALL_MEALS;
    if (campus === 'Fazenda') return weekday === 0 || weekday === 6 ? [] : DAY_MEALS;
    return ALL_MEALS;
}

export function hasAnyMeal(menu: DailyMenu | undefined): boolean {
    if (!menu) return false;
    return Boolean(menu.breakfast?.length || menu.lunch?.length || menu.dinner?.length);
}

export function emptyMenuReason(
    menu: DailyMenu | undefined,
    campus: Campus,
    date: string,
    meal: MealKey
): EmptyMenuReason {
    const offered = offeredMeals(campus, date);
    if (offered.length === 0) return 'campus_closed';
    if (!offered.includes(meal)) return 'meal_not_offered';
    if (!menu) return 'unpublished';
    return hasAnyMeal(menu) ? 'meal_unavailable' : 'closed_day';
}

/** O mesmo motivo para o dia inteiro, quando nenhuma refeição foi escolhida. */
export function emptyDayReason(
    menu: DailyMenu | undefined,
    campus: Campus,
    date: string
): EmptyMenuReason {
    if (offeredMeals(campus, date).length === 0) return 'campus_closed';
    return menu ? 'closed_day' : 'unpublished';
}

/** Por que não há pratos, em palavras. Sem `meal`, fala do dia inteiro. */
export function emptyMenuText(
    reason: EmptyMenuReason,
    campus: Campus,
    meal?: string
): { title: string; description: string } {
    const name = meal?.toLowerCase() ?? 'refeições';
    // a Ceilândia abre aos sábados sem jantar; os outros fecham o fim de semana ou não servem a refeição
    const saturdays = campus === 'Ceilandia';
    const closedOn = saturdays ? 'aos domingos' : 'aos fins de semana';
    const texts: Record<EmptyMenuReason, { title: string; description: string }> = {
        campus_closed: {
            title: `Sem refeições ${closedOn}`,
            description: `Este campus não abre ${closedOn}.`
        },
        meal_not_offered: {
            title: `Sem ${name} ${saturdays ? 'aos sábados' : 'neste campus'}`,
            description: `Este campus não oferece ${name}${saturdays ? ' aos sábados' : ''}.`
        },
        closed_day: {
            title: 'Sem refeições neste dia',
            description: 'Este campus não tem atendimento nesta data.'
        },
        meal_unavailable: {
            title: `Sem ${name} neste dia`,
            description: `Este campus não oferece ${name} nesta data.`
        },
        unpublished: {
            title: 'Cardápio não publicado',
            description: `Ainda não há pratos divulgados para ${meal ? 'esta refeição' : 'este dia'}.`
        }
    };
    return texts[reason];
}

const MEAL_FALLBACK_ORDER: readonly MealKey[] = ['lunch', 'breakfast', 'dinner'];

function pickTargetMenu(
    menus: readonly DailyMenu[],
    selectedDate: string,
    today: string,
    campus: Campus
): { date: string; menu?: DailyMenu } | null {
    const todayMenu = menus.find((menu) => menu.date === today);
    if (todayMenu && hasAnyMeal(todayMenu)) return { date: today, menu: todayMenu };

    const sameWeek = weekDays(selectedDate, 7)[0].date === weekDays(today, 7)[0].date;
    if (!todayMenu && !sameWeek && offeredMeals(campus, today).length > 0) {
        return { date: today };
    }

    const available = menus.filter(hasAnyMeal);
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
    campus: Campus
): { date: string; meal: MealKey } | null {
    const target = pickTargetMenu(weekMenus ?? [], selectedDate, defaults.date, campus);
    if (!target || target.date === selectedDate) return null;

    const offered = offeredMeals(campus, target.date);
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
