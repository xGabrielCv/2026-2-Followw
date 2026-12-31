import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterContextProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { afterEach, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { SemesterOverview } from '#/components/home/SemesterOverview';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const classroom = (semester: string): Classroom => ({
    id: semester,
    number: '01',
    semester,
    current: true,
    schedule: '24M12',
    professors: [],
    subject: { code: 'FGA0001', name: 'Cálculo' }
});

function mount(countSummer: boolean, classrooms?: Classroom[], date = '2026-12-23') {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    return dom.testing.render(
        <QueryClientProvider client={new QueryClient()}>
            <RouterContextProvider router={router}>
                <SemesterOverview date={date} countSummer={countSummer} classrooms={classrooms} />
            </RouterContextProvider>
        </QueryClientProvider>
    );
}

test('conta os dias até o verão quando o painel pede', () => {
    const view = mount(true);
    expect(view.queryByText(/19 dias até o início das aulas de verão/)).not.toBeNull();
});

test('desligada, o cartão segue mostrando só as datas', () => {
    const view = mount(false);
    expect(view.queryByText(/até o início/)).toBeNull();
    expect(view.queryByText(/Aulas de 11\/01 a 17\/02/)).not.toBeNull();
});

test('nas férias, as turmas do semestre que acabou não contam no próximo', () => {
    const previous = [classroom('2026.2')];
    expect(mount(false, previous).queryByText('Turmas no semestre')).toBeNull();
    dom.testing.cleanup();
    expect(mount(false, previous, '2026-11-09').queryByText('Turmas no semestre')).not.toBeNull();
});

test.each([
    ['2026-12-12', /2 dias até o fim das aulas/],
    ['2026-12-13', /1 dia até o fim das aulas/],
    ['2026-12-14', /último dia de aulas/],
    ['2026-12-15', /^Aulas encerradas em 14\/12$/]
])('no fim do semestre, em %s, a contagem termina junto com as aulas', (date, label) => {
    expect(mount(false, undefined, date).queryByText(label)).not.toBeNull();
});
