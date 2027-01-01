import { environmentManager, QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, test } from 'bun:test';

import { loadExtra, loadQuery } from '#/queries/load';

const queryKey = ['get', '/classrooms'];

describe('loadQuery', () => {
    test('sem cache espera a rede', async () => {
        const client = new QueryClient();
        expect(await loadQuery(client, { queryKey, queryFn: async () => 'rede' })).toBe('rede');
    });

    test('com cache velho resolve na hora e revalida em segundo plano', async () => {
        const client = new QueryClient();
        client.setQueryData(queryKey, 'salvo', { updatedAt: 0 });
        const network = Promise.withResolvers<string>();

        expect(await loadQuery(client, { queryKey, queryFn: () => network.promise })).toBe('salvo');

        network.resolve('novo');
        await network.promise;
        await Promise.resolve();
        expect(client.getQueryData<string>(queryKey)).toBe('novo');
    });

    test('falha ao revalidar mantém o dado salvo sem rejeitar', async () => {
        const client = new QueryClient();
        client.setQueryData(queryKey, 'salvo', { updatedAt: 0 });

        const data = await loadQuery(client, {
            queryKey,
            queryFn: (): Promise<string> => Promise.reject(new TypeError('offline'))
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(data).toBe('salvo');
        expect(client.getQueryData<string>(queryKey)).toBe('salvo');
    });
});

describe('loadExtra', () => {
    afterEach(() => environmentManager.setIsServer(() => typeof window === 'undefined'));

    test('no servidor a página espera o dado; no navegador abre sem ele', async () => {
        for (const server of [true, false]) {
            environmentManager.setIsServer(() => server);
            const client = new QueryClient();
            const network = Promise.withResolvers<string>();
            let opened = false;
            const loading = loadExtra(client, { queryKey, queryFn: () => network.promise }).then(
                () => (opened = true)
            );
            // oxlint-disable-next-line no-await-in-loop -- um ambiente de cada vez
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(opened).toBe(!server);
            network.resolve('nota');
            // oxlint-disable-next-line no-await-in-loop
            await loading;
        }
    });

    test('a falha não derruba a página', async () => {
        environmentManager.setIsServer(() => true);
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        await loadExtra(client, {
            queryKey,
            queryFn: (): Promise<string> => Promise.reject(new TypeError('offline'))
        });
        expect(client.getQueryData<string>(queryKey)).toBeUndefined();
    });
});
