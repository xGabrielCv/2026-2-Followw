import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterContextProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { expect, test } from 'bun:test';

import { SemesterOverview } from '#/components/home/SemesterOverview';

import { useDom } from '../../helpers/dom';

const dom = useDom();

function mount(countSummer: boolean) {
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    return dom.testing.render(
        <QueryClientProvider client={new QueryClient()}>
            <RouterContextProvider router={router}>
                <SemesterOverview date="2026-12-23" countSummer={countSummer} />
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
