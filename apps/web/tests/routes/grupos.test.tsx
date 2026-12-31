import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { meQueryOptions } from '#/queries/me';
import { offerSemestersQueryOptions } from '#/queries/subjects';
import { Route } from '#/routes/_app/grupos';

import { useDom } from '../helpers/dom';

const dom = useDom();
const EMPTY = 'Nenhuma oferta de turmas carregada ainda.';
const realFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
let answer: () => Promise<Response>;

beforeEach(() => {
    Object.defineProperty(globalThis, 'fetch', {
        value: () => answer(),
        configurable: true,
        writable: true
    });
});
afterEach(() => {
    dom.testing.cleanup();
    if (realFetch) Object.defineProperty(globalThis, 'fetch', realFetch);
});

async function open(offer?: string[]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(meQueryOptions.queryKey, null);
    if (offer) client.setQueryData(offerSemestersQueryOptions.queryKey, offer);
    const Page = Route.options.component!;
    const router = createRouter({
        routeTree: createRootRoute({ component: () => <Page /> }),
        history: createMemoryHistory()
    });
    await router.load();
    return dom.testing.render(
        <QueryClientProvider client={client}>
            <NuqsTestingAdapter>
                <RouterProvider router={router} />
            </NuqsTestingAdapter>
        </QueryClientProvider>
    );
}

test('enquanto a oferta não chega, os grupos avisam que estão carregando', async () => {
    answer = () => new Promise(() => {});
    const page = await open();
    expect(await page.findByText('Carregando turmas...')).toBeDefined();
    expect(page.queryByText(EMPTY)).toBeNull();
});

test('se a oferta não carrega, os grupos dizem isso e oferecem tentar de novo', async () => {
    answer = async () => Response.json({ detail: 'fora do ar' }, { status: 503 });
    const page = await open();
    expect(await page.findByText('Não foi possível carregar a oferta de turmas.')).toBeDefined();
    expect(page.queryByText(EMPTY)).toBeNull();
});

test('sem oferta coletada, os grupos dizem que não há', async () => {
    answer = async () => Response.json([]);
    expect(await (await open([])).findByText(EMPTY)).toBeDefined();
});
