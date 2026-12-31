import type { Middleware } from 'openapi-fetch';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterContextProvider
} from '@tanstack/react-router';
import { afterEach, expect, test } from 'bun:test';

import { BackgroundSync } from '#/integrations/prefetch/BackgroundSync';
import { appConfigQueryOptions } from '#/queries/app-config';
import { apiClient } from '#/queries/client';
import { meQueryOptions } from '#/queries/me';

import { useDom } from '../../helpers/dom';
import { userProfile } from '../../helpers/profile';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

test.each([
    [true, true],
    [false, false]
])('com a opção do painel em %p, o carregamento em segundo plano roda: %p', async (enabled) => {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } }
    });
    client.setQueryData(
        meQueryOptions.queryKey,
        // cada caso com a sua matrícula: a última execução é lembrada por conta
        userProfile({ registration: enabled ? '251000001' : '251000002' })
    );
    client.setQueryData(appConfigQueryOptions.queryKey, {
        flags: { background_sync: enabled },
        menu: {},
        entry: {}
    } as never);
    const asked: string[] = [];
    const middleware: Middleware = {
        onRequest({ request }) {
            asked.push(new URL(request.url).pathname.replace('/api', ''));
            return Response.json([]);
        }
    };
    apiClient.use(middleware);
    const router = createRouter({
        routeTree: createRootRoute(),
        history: createMemoryHistory({ initialEntries: ['/'] })
    });
    try {
        dom.testing.render(
            <QueryClientProvider client={client}>
                <RouterContextProvider router={router}>
                    <BackgroundSync />
                </RouterContextProvider>
            </QueryClientProvider>
        );
        await dom.testing.act(() => Bun.sleep(1100));
        expect(asked.includes('/classrooms')).toBe(enabled);
    } finally {
        apiClient.eject(middleware);
        client.clear();
    }
});
