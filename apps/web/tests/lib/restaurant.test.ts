import { describe, expect, test } from 'bun:test';

import type { DailyMenu, MenuSection } from '#/queries/restaurant';

import {
    cardIsExpired,
    closureOn,
    currentOrNextMeal,
    DEFAULT_RESTAURANT,
    emptyMenuReason,
    emptyMenuText,
    fallbackMenuSelection,
    formatMenuDay,
    highlightMenu,
    insufficientMealBalance,
    offeredMeals,
    previewMenuMeals,
    type RestaurantSettings
} from '#/lib/restaurant';
import { nowInBrasilia } from '#/lib/schedule';

describe('currentOrNextMeal', () => {
    test.each([
        ['06:00', 'breakfast'],
        ['07:00', 'breakfast'],
        ['08:00', 'breakfast'],
        ['09:29', 'breakfast'],
        ['09:30', 'lunch'],
        ['10:30', 'lunch'],
        ['11:00', 'lunch'],
        ['14:29', 'lunch'],
        ['14:30', 'dinner'],
        ['17:00', 'dinner'],
        ['19:29', 'dinner']
    ] as const)('às %s seleciona %s', (time, meal) => {
        const selected = currentOrNextMeal({ date: '2026-10-05', weekday: 1, time });
        expect(selected.meal.key).toBe(meal);
        expect(selected.date).toBe('2026-10-05');
    });

    test.each(['19:30', '23:59'])('após o jantar mostra café do dia seguinte às %s', (time) => {
        const selected = currentOrNextMeal({ date: '2026-12-31', weekday: 4, time });
        expect(selected.meal.key).toBe('breakfast');
        expect(selected.date).toBe('2027-01-01');
    });

    test('usa o horário de Brasília, independentemente do fuso do navegador', () => {
        const selected = currentOrNextMeal(nowInBrasilia(new Date('2026-10-05T12:29:00Z')));
        expect(selected.meal.key).toBe('breakfast');
    });
});

describe('insufficientMealBalance', () => {
    const now = { date: '2026-10-05', weekday: 1, time: '12:00' };

    test.each([
        [2, '08:00', 'breakfast', 2],
        [2, '09:30', 'lunch', 4.5],
        [2, '14:30', 'dinner', 4.5],
        [2, '19:30', 'breakfast', 2],
        [4, '08:00', 'breakfast', 1.5],
        [4, '09:30', 'lunch', 2.5],
        [4, '14:30', 'dinner', 2.5],
        [4, '19:30', 'breakfast', 1.5]
    ] as const)('grupo %s às %s compara o saldo com %s a R$ %s', (group, time, meal, price) => {
        const warning = insufficientMealBalance('0.00', group, { ...now, time });
        expect(warning?.meal.key).toBe(meal);
        expect(warning?.price).toBe(price);
        expect(warning?.shortfall).toBe(price);
        expect(insufficientMealBalance(price.toFixed(2), group, { ...now, time })).toBeNull();
    });

    test('calcula a diferença em centavos, inclusive para saldo negativo', () => {
        expect(insufficientMealBalance('4.49', 2, now)?.shortfall).toBe(0.01);
        expect(insufficientMealBalance('-1.00', 4, now)?.shortfall).toBe(3.5);
        expect(insufficientMealBalance('5.00', 2, now)).toBeNull();
    });

    test.each([1, 3, null, undefined])('não presume preço para o grupo %s', (group) => {
        expect(insufficientMealBalance('-10.00', group, now)).toBeNull();
    });

    test.each([null, undefined, '', 'NaN'])('não avisa sem saldo conhecido: %s', (balance) => {
        expect(insufficientMealBalance(balance, 2, now)).toBeNull();
    });
});

describe('cardIsExpired', () => {
    test('a validade inclui todo o mês informado pelo SIGAA', () => {
        expect(cardIsExpired('2026-10-01', '2026-10-01')).toBe(false);
        expect(cardIsExpired('2026-10-01', '2026-10-31')).toBe(false);
        expect(cardIsExpired('2026-10-01', '2026-11-01')).toBe(true);
        expect(cardIsExpired('2026-12-01', '2027-01-01')).toBe(true);
    });
});

function section(key: MenuSection['key'], name = key ?? 'Sem chave'): MenuSection {
    return { key, name, items: [name] };
}

describe('highlightMenu', () => {
    test('destaca o prato principal com as opções vegetarianas', () => {
        const sections = [
            section('salad_1'),
            section('main_dish'),
            section('main_dish_vegetarian'),
            section('main_dish_vegan'),
            section(null)
        ];
        const { main, alternatives, others } = highlightMenu(sections);
        expect(main?.key).toBe('main_dish');
        expect(alternatives.map((s) => s.key)).toEqual(['main_dish_vegetarian', 'main_dish_vegan']);
        expect(others.map((s) => s.key)).toEqual(['salad_1', null]);
    });

    test('no café destaca o complemento padrão', () => {
        const sections = [section('drink'), section('complement'), section('complement_vegan')];
        const { main, alternatives, others } = highlightMenu(sections);
        expect(main?.key).toBe('complement');
        expect(alternatives.map((s) => s.key)).toEqual(['complement_vegan']);
        expect(others.map((s) => s.key)).toEqual(['drink']);
    });

    test('sem prato principal nem complemento mantém tudo na lista', () => {
        const sections = [section('drink'), section('main_dish_vegan')];
        expect(highlightMenu(sections)).toEqual({ main: null, alternatives: [], others: sections });
    });
});

describe('formatMenuDay', () => {
    test.each([
        ['2026-11-01', 'ontem'],
        ['2026-11-02', 'hoje'],
        ['2026-11-03', 'amanhã'],
        ['2026-11-04', 'qua., 04/11'],
        ['2026-10-31', 'sáb., 31/10']
    ])('%s vira %s', (date, label) => {
        expect(formatMenuDay(date, '2026-11-02')).toBe(label);
    });
});

describe('estados vazios e fallback do RU por campus', () => {
    const lunchOnly: DailyMenu = {
        date: '2026-10-05',
        breakfast: null,
        lunch: [section('main_dish', 'Frango')],
        dinner: null
    };
    const closed: DailyMenu = {
        date: '2026-10-06',
        breakfast: null,
        lunch: null,
        dinner: null
    };

    test('identifica as refeições oferecidas por campus e dia da semana', () => {
        // 2026-10-03 = sábado, 2026-10-04 = domingo, 2026-10-05 = segunda
        expect(offeredMeals('Gama', '2026-10-03')).toEqual([]);
        expect(offeredMeals('Gama', '2026-10-05')).toEqual(['breakfast', 'lunch', 'dinner']);
        expect(offeredMeals('Ceilandia', '2026-10-03')).toEqual(['breakfast', 'lunch']);
        expect(offeredMeals('Ceilandia', '2026-10-04')).toEqual([]);
        expect(offeredMeals('Fazenda', '2026-10-05')).toEqual(['breakfast', 'lunch']);
        expect(offeredMeals('Darcy', '2026-10-04')).toEqual(['breakfast', 'lunch', 'dinner']);
    });

    test('classifica corretamente o motivo de cardápio vazio', () => {
        expect(emptyMenuReason(undefined, 'Gama', '2026-10-03', 'lunch')).toBe('campus_closed');
        expect(emptyMenuReason(undefined, 'Ceilandia', '2026-10-03', 'dinner')).toBe(
            'meal_not_offered'
        );
        expect(emptyMenuReason(undefined, 'Fazenda', '2026-10-05', 'dinner')).toBe(
            'meal_not_offered'
        );
        expect(emptyMenuReason(closed, 'Darcy', '2026-10-06', 'lunch')).toBe('closed_day');
        expect(emptyMenuReason(lunchOnly, 'Darcy', '2026-10-05', 'dinner')).toBe(
            'meal_unavailable'
        );
        expect(emptyMenuReason(undefined, 'Darcy', '2026-10-05', 'lunch')).toBe('unpublished');
    });

    test('sugere voltar ao dia disponível mais próximo', () => {
        const selection = fallbackMenuSelection(
            [lunchOnly, closed],
            '2026-10-06',
            { date: '2026-10-06', meal: 'dinner' },
            'Darcy'
        );
        expect(selection).toEqual({ date: '2026-10-05', meal: 'lunch' });
    });
});

describe('o que o painel muda no RU', () => {
    const settings = (changes: Partial<RestaurantSettings>): RestaurantSettings => ({
        ...DEFAULT_RESTAURANT,
        ...changes
    });
    const recess = settings({
        closures: [
            { campus: 'Gama', starts: '2026-10-05', ends: '2026-10-09', message: 'Obra.' },
            { campus: 'todos', starts: '2026-12-24', ends: '2026-12-24', message: '' }
        ]
    });
    const published: DailyMenu = {
        date: '2026-10-06',
        breakfast: null,
        lunch: [section('main_dish', 'Frango')],
        dinner: null
    };

    test('o horário novo muda qual é a próxima refeição', () => {
        const later = settings({
            times: { ...DEFAULT_RESTAURANT.times, lunch: { start: '11:00', end: '15:00' } }
        });
        const now = { date: '2026-10-05', weekday: 1, time: '14:45' };
        expect(currentOrNextMeal(now).meal.key).toBe('dinner');
        expect(currentOrNextMeal(now, later).meal).toEqual({
            key: 'lunch',
            label: 'Almoço',
            start: '11:00',
            end: '15:00'
        });
    });

    test('o preço novo vale no aviso de saldo, que também pode ser desligado', () => {
        const now = { date: '2026-10-05', weekday: 1, time: '12:00' };
        const dearer = settings({ group_2: { breakfast: 300, lunch: 610, dinner: 610 } });
        expect(insufficientMealBalance('5.00', 2, now)).toBeNull();
        expect(insufficientMealBalance('5.00', 2, now, dearer)?.price).toBe(6.1);
        expect(
            insufficientMealBalance('0.00', 2, now, settings({ low_balance: false }))
        ).toBeNull();
    });

    test('o fechamento vale nos dois extremos, só no campus marcado', () => {
        expect(closureOn('Gama', '2026-10-04', recess)).toBeUndefined();
        expect(closureOn('Gama', '2026-10-05', recess)?.message).toBe('Obra.');
        expect(closureOn('Gama', '2026-10-09', recess)?.message).toBe('Obra.');
        expect(closureOn('Gama', '2026-10-10', recess)).toBeUndefined();
        expect(closureOn('Darcy', '2026-10-06', recess)).toBeUndefined();
        expect(closureOn('Darcy', '2026-12-24', recess)).toBeDefined();
    });

    test('fechado, não oferece nada e vence o cardápio já publicado', () => {
        expect(offeredMeals('Gama', '2026-10-06', recess)).toEqual([]);
        expect(emptyMenuReason(published, 'Gama', '2026-10-06', 'lunch', recess)).toBe('closure');
        const now = { date: '2026-10-05', weekday: 1, time: '12:00' };
        const dishes = (campus: 'Gama' | 'Darcy') =>
            previewMenuMeals([published], '2026-10-06', now, campus, recess).map(
                (meal) => meal.dish
            );
        expect(dishes('Darcy')).toContain('Frango');
        expect(dishes('Gama')).toEqual([undefined, undefined, undefined]);
        expect(
            fallbackMenuSelection(
                [published],
                '2026-10-05',
                { date: '2026-10-05', meal: 'lunch' },
                'Gama',
                recess
            )
        ).toBeNull();
    });

    test('diz o período e o motivo do fechamento', () => {
        expect(emptyMenuText('closure', 'Gama', '2026-10-06', undefined, recess)).toEqual({
            title: 'RU fechado',
            description: 'Sem atendimento de 05/10 a 09/10. Obra.'
        });
        expect(emptyMenuText('closure', 'Darcy', '2026-12-24', undefined, recess).description).toBe(
            'Sem atendimento em 24/12.'
        );
    });

    // o texto antigo era fixo por campus: dizia que Ceilândia fechava "aos domingos" mesmo que o
    // dia fosse outro
    test.each([
        ['Gama', '2026-10-03', 'Sem refeições aos fins de semana'],
        ['Fazenda', '2026-10-04', 'Sem refeições aos fins de semana'],
        ['Ceilandia', '2026-10-04', 'Sem refeições aos domingos']
    ] as const)('%s fechado em %s: %s', (campus, date, title) => {
        expect(emptyMenuText('campus_closed', campus, date).title).toBe(title);
    });

    test('a refeição que falta é dita só nos dias em que falta', () => {
        const dinner = { key: 'dinner', label: 'Jantar' } as const;
        expect(emptyMenuText('meal_not_offered', 'Ceilandia', '2026-10-03', dinner)).toEqual({
            title: 'Sem jantar aos sábados',
            description: 'Este campus não oferece jantar aos sábados.'
        });
        expect(emptyMenuText('meal_not_offered', 'Fazenda', '2026-10-05', dinner)).toEqual({
            title: 'Sem jantar neste campus',
            description: 'Este campus não oferece jantar.'
        });
    });

    test('campus sem nenhum dia marcado aparece fechado, sem dizer um dia errado', () => {
        const shut = settings({
            campuses: {
                ...DEFAULT_RESTAURANT.campuses,
                Gama: { weekdays: [], saturday: [], sunday: [] }
            }
        });
        expect(emptyMenuReason(undefined, 'Gama', '2026-10-05', 'lunch', shut)).toBe(
            'campus_closed'
        );
        expect(emptyMenuText('campus_closed', 'Gama', '2026-10-05', undefined, shut)).toEqual({
            title: 'Sem refeições neste campus',
            description: 'Este campus não tem atendimento.'
        });
    });
});
