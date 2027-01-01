import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterContextProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { beforeAll, describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { nowInBrasilia } from '#/lib/schedule';
import { appConfigQueryOptions } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

import { useBaseUi } from '../../helpers/base-ui';
import { useDom } from '../../helpers/dom';

const dom = useDom();
useBaseUi();
let RecapSetting: typeof import('#/components/profile/RecapSetting').RecapSetting;

beforeAll(async () => {
    ({ RecapSetting } = await import('#/components/profile/RecapSetting'));
});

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
    return view;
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

    test('com o histórico desligado no painel, não sobra mês para rever', () => {
        const view = open([turma('2026.1')], { history: false });
        expect(links()).toEqual([]);
        expect(view.container.textContent).toContain('Ainda não há um mês com aulas suas');
        dom.testing.cleanup();
    });

    test('o mês aberto agora vem primeiro e abre sem escolher mês', () => {
        const month = nowInBrasilia().date.slice(0, 7);
        open([turma('2026.1')], { mode: 'always', month: '2026-05', history: true });
        expect(links()[0]).toBe('/recap');
        expect(links()).not.toContain('/recap?mes=2026-05');
        expect(document.body.textContent).toContain('Aberto agora');
        expect(month >= '2026-05').toBe(true);
        dom.testing.cleanup();
    });
});
