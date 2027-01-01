import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterProvider,
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter
} from '@tanstack/react-router';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';

import type { components } from '#/queries/schema.gen';

import { meQueryOptions } from '#/queries/me';
import { settingsStore } from '#/queries/settings';
import { Route } from '#/routes/_app/perfil';

test('o Perfil limita a bio e guarda o lugar da Conta', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const user: components['schemas']['UserProfile'] = {
        name: 'Nome Discente',
        registration: '202600001',
        photo: null,
        bio: 'a'.repeat(1024) + 'Trecho acima do limite',
        unit: null,
        course: { id: 42, name: 'Curso Teste', shift: null },
        entry_semester: null,
        integralization: null,
        workload: null,
        period_max_workload: null,
        ira: null,
        mp: null,
        level: 'Graduação'
    };
    client.setQueryData(meQueryOptions.queryKey, user);
    settingsStore('202600001').set({ displayName: 'Renan' });
    const root = createRootRoute();
    const app = createRoute({ getParentRoute: () => root, id: '_app' });
    const perfil = createRoute({
        getParentRoute: () => app,
        path: '/perfil',
        component: Route.options.component,
        validateSearch: Route.options.validateSearch
    });
    const router = createRouter({
        routeTree: root.addChildren([app.addChildren([perfil])]),
        history: createMemoryHistory({ initialEntries: ['/perfil?conta=inventada'] })
    });
    await router.load();
    const browser = new Window();
    try {
        browser.document.body.innerHTML = renderToStaticMarkup(
            <QueryClientProvider client={client}>
                <RouterProvider router={router as never} />
            </QueryClientProvider>
        );
        const { body } = browser.document;
        expect(body.textContent).toContain('a'.repeat(1024));
        expect(body.textContent).not.toContain('Trecho acima do limite');
        // o HTML do servidor não tem a configuração do painel: guarda o lugar das linhas da Conta
        const account = body.querySelector('section[aria-label="Conta"]');
        expect(account?.textContent).toContain('Carregando as opções da conta...');
        expect(account?.querySelectorAll('[data-slot="card"] > *').length).toBe(7);
        expect(account?.querySelectorAll('a, button').length).toBe(0);
    } finally {
        client.clear();
        await browser.happyDOM.abort();
    }
});
