import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import type { DailyMenu } from '#/queries/restaurant';

import { PublicInfoSection } from '#/components/home/PublicInfoSection';

async function renderSection(props: React.ComponentProps<typeof PublicInfoSection>) {
    const rootRoute = createRootRoute({ component: () => <PublicInfoSection {...props} /> });
    const routeTree = rootRoute.addChildren([
        createRoute({ getParentRoute: () => rootRoute, path: '/ru' })
    ]);
    const router = createRouter({ routeTree, history: createMemoryHistory() });
    await router.load();

    return renderToStaticMarkup(<RouterProvider router={router} />);
}

const menu: DailyMenu = {
    date: '2026-10-05',
    breakfast: [{ key: 'complement', name: 'Complemento', items: ['Pão com ovos'] }],
    lunch: [
        { key: 'salad_1', name: 'Salada', items: ['Alface'] },
        { key: 'main_dish', name: 'Prato principal', items: ['Frango assado'] }
    ],
    dinner: [{ key: 'main_dish', name: 'Prato principal', items: ['Lagarto ao molho'] }]
};

// segunda, terça, sexta e sábado da semana do cardápio de exemplo
const monday = { date: '2026-10-05', weekday: 1, time: '11:10' };
const base = { campus: 'Darcy', menus: [menu], date: monday.date, now: monday } as const;
const props = (extra: Partial<React.ComponentProps<typeof PublicInfoSection>>) => ({
    ...base,
    menus: [menu],
    day: 'Hoje',
    ...extra
});

describe('PublicInfoSection', () => {
    test('em outro dia, mostra o prato principal de cada refeição e o campus', async () => {
        const markup = await renderSection(
            props({
                campus: 'Gama',
                day: 'Segunda-feira',
                now: { date: '2026-10-06', weekday: 2, time: '11:10' }
            })
        );

        expect(markup).toContain('Campus Gama');
        expect(markup).toContain('Pratos principais · Segunda-feira');
        expect(markup).toContain('Pão com ovos');
        expect(markup).toContain('Frango assado');
        expect(markup).toContain('Lagarto ao molho');
        expect(markup).not.toContain('Alface');
        expect(markup).toContain('aria-label="Ver cardápio do RU"');
    });

    test('destaca a próxima refeição e abre o dia e a refeição certos no RU', async () => {
        const markup = await renderSection(props({}));

        expect(markup).toContain('Frango assado');
        expect(markup).not.toContain('Lagarto ao molho');
        expect(markup).toContain('meal=lunch');
        expect(markup).toContain(menu.date);
    });

    test('sem cardápio, diz o que houve: carregando, falha ou ainda não divulgado', async () => {
        const empty = { menus: [] };
        expect(await renderSection(props({ ...empty, isLoading: true }))).toContain(
            'Carregando cardápio...'
        );
        const failed = await renderSection(props({ ...empty, isLoadingError: true }));
        expect(failed).toContain('Não foi possível carregar o cardápio.');
        expect(failed).not.toContain('divulgados');
        expect(await renderSection(props(empty))).toContain(
            'Ainda não há pratos divulgados para esta refeição.'
        );
        expect(await renderSection(props({ ...empty, date: '2026-10-07' }))).toContain(
            'Ainda não há pratos divulgados para este dia.'
        );
    });

    test('campus fechado no dia não parece cardápio atrasado', async () => {
        const saturday = await renderSection(
            props({ campus: 'Gama', date: '2026-10-10', day: 'Sábado' })
        );
        expect(saturday).toContain('Este campus não abre aos fins de semana.');

        // sexta à noite, a próxima refeição já é a de amanhã
        const friday = await renderSection(
            props({
                campus: 'Gama',
                date: '2026-10-09',
                now: { date: '2026-10-09', weekday: 5, time: '20:10' }
            })
        );
        expect(friday).toContain('Café da manhã · amanhã');
        expect(friday).toContain('Este campus não abre aos fins de semana.');
        expect(friday).not.toContain('hoje');
    });
});
