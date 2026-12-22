import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterContextProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import type { Classroom } from '#/queries/classrooms';

import { appConfigQueryOptions } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

import { useDom } from '../../helpers/dom';

const dom = useDom();
let RecapSetting: typeof import('#/components/profile/RecapSetting').RecapSetting;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({ RecapSetting } = await import('#/components/profile/RecapSetting'));
});

afterAll(() => restoreLayoutEffect?.());

const turma = (semester: string): Classroom =>
    ({
        id: semester,
        semester,
        status: 'approved',
        professors: [],
        schedule: '35M12',
        subject: { code: 'MAT0001', name: 'Cálculo' }
    }) as unknown as Classroom;

function open(classrooms: Classroom[], recap: Record<string, unknown> = {}, on = true) {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, {
        flags: { recap: on },
        recap: {
            mode: 'monthly',
            days_before: 5,
            days_after: 5,
            month: 'auto',
            history: true,
            history_months: 24,
            ...recap
        }
    } as never);
    client.setQueryData(allClassroomsQueryOptions.queryKey, classrooms);
    const router = createRouter({
        routeTree: createRootRoute(),
        history: createMemoryHistory()
    });
    const view = dom.testing.render(
        <RouterContextProvider router={router}>
            <QueryClientProvider client={client}>
                <RecapSetting />
            </QueryClientProvider>
        </RouterContextProvider>
    );
    const button = view.queryByRole('button', { name: /Recap do mês/ });
    if (button) dom.testing.fireEvent.click(button);
    return { view, button };
}

const links = () =>
    [...document.querySelectorAll('a')].map((item) => item.getAttribute('href') ?? '');

describe('recaps anteriores no Perfil', () => {
    test('lista só os meses em que a pessoa teve aula, com o semestre de cada turma', () => {
        open([turma('2026.1')]);
        expect(links()).toContain('/recap?mes=2026-03');
        expect(links()).toContain('/recap?mes=2026-07');
        // agosto é do semestre seguinte, em que não houve turma
        expect(links().join()).not.toContain('2026-08');
        dom.testing.cleanup();
    });

    test('some quando o painel desliga o histórico ou o recap', () => {
        expect(open([turma('2026.1')], { history: false }).button).toBeNull();
        dom.testing.cleanup();
        expect(open([turma('2026.1')], {}, false).button).toBeNull();
        dom.testing.cleanup();
    });
});
