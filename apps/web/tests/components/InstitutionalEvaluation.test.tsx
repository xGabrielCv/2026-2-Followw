import type { Middleware } from 'openapi-fetch';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterContextProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { afterEach, expect, test } from 'bun:test';

import { HomeInsights } from '#/components/home/HomeInsights';
import { shouldPersistQuery } from '#/integrations/offline/storage';
import { apiClient } from '#/queries/client';

import { useDom } from '../helpers/dom';
import { userProfile } from '../helpers/profile';

const dom = useDom();
const path = '/me/institutional-evaluation';
let middleware: Middleware;
afterEach(() => apiClient.eject(middleware));

function mount(available: boolean, loggedIn = true) {
    const client = new QueryClient();
    const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
    const requests: string[] = [];
    middleware = {
        onRequest: ({ request }) => {
            requests.push(request.method + ' ' + new URL(request.url).pathname);
            return Response.json({ available });
        }
    };
    apiClient.use(middleware);
    const view = dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterContextProvider router={router}>
                <HomeInsights user={loggedIn ? userProfile() : null} date="2026-12-11" />
            </RouterContextProvider>
        </QueryClientProvider>
    );
    return { view, client, requests };
}

test('mostra acesso oficial em Semestre só com confirmação e sem persistir', async () => {
    const { view, client, requests } = mount(true);
    const link = await view.findByRole('link', { name: /Abrir SIGAA/ });
    expect(link.closest('section')?.getAttribute('aria-label')).toBe('Semestre');
    expect(link.getAttribute('href')).toBe('https://sigaa.unb.br/sigaa/verPortalDiscente.do');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(requests).toEqual(['GET /api' + path]);
    const query = client.getQueryCache().find({ queryKey: ['get', path], exact: false })!;
    expect(shouldPersistQuery(query)).toBe(false);
    middleware.onRequest = () => {
        throw new Error('indisponível');
    };
    await dom.testing.act(async () => {
        await client.invalidateQueries();
    });
    await dom.testing.waitFor(() => expect(view.queryByText('Avaliação institucional')).toBeNull());
});

test('oculta avaliação sem pendência', async () => {
    const { view, client } = mount(false);
    await dom.testing.waitFor(() =>
        expect(client.getQueryCache().getAll()[0]?.state.status).toBe('success')
    );
    expect(view.queryByText('Avaliação institucional')).toBeNull();
});

test('visitante não consulta nem vê avaliação', () => {
    const { view, client } = mount(true, false);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(view.queryByText('Avaliação institucional')).toBeNull();
});
