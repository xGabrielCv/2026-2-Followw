import type { Middleware } from 'openapi-fetch';

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Wrapped } from '#/lib/wrapped/types';
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { periodFromKey } from '#/lib/wrapped/period';
import { prepareWrappedInBackground, wrappedQueryOptions } from '#/lib/wrapped/use-wrapped';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';

const user = { registration: '251000000', name: 'Estudante Teste' } as UserProfile;
const period = periodFromKey('2025')!;
const turmas = (grade: string | null) =>
    [
        {
            id: 'T1',
            number: '01',
            semester: '2025.2',
            current: false,
            status: 'concluido',
            grade,
            professors: [],
            subject: { code: 'MAT0001', name: 'MATEMÁTICA', hours: 60 }
        }
    ] as unknown as Classroom[];

let client: QueryClient;
let middleware: Middleware;
let espera: Promise<void>;

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    espera = Promise.resolve();
    middleware = {
        onRequest: async ({ request }) => {
            await espera;
            return new URL(request.url).pathname.endsWith('/frequency')
                ? Response.json({ lessons: [] })
                : Response.json([]);
        }
    };
    apiClient.use(middleware);
});
afterEach(() => {
    apiClient.eject(middleware);
    client.clear();
});

function preparar(all: Classroom[], signal?: AbortSignal) {
    client.setQueryData(allClassroomsQueryOptions.queryKey, all);
    return prepareWrappedInBackground(client, user, period, false, all, signal);
}

describe('preparo do Wrapped em segundo plano', () => {
    test('menção nova refaz o resultado mesmo com o salvo dentro do prazo', async () => {
        const { queryKey } = wrappedQueryOptions(client, user, period, false);
        expect(await preparar(turmas(null))).toBe('updated');
        expect(client.getQueryData<Wrapped>(queryKey)?.signature).toContain('|-|');
        expect(await preparar(turmas(null))).toBe('cached');

        expect(await preparar(turmas('SS'))).toBe('updated');
        expect(client.getQueryData<Wrapped>(queryKey)?.signature).toContain('|SS|');
    });

    test('interromper o preparo não cancela o Wrapped aberto na tela', async () => {
        let liberar = () => {};
        espera = new Promise((resolve) => {
            liberar = resolve;
        });
        const controller = new AbortController();
        const running = preparar(turmas('MS'), controller.signal);
        const options = wrappedQueryOptions(client, user, period, false);
        const stop = new QueryObserver(client, options).subscribe(() => {});
        controller.abort();
        liberar();
        await running;
        expect(client.getQueryData<Wrapped>(options.queryKey)?.signature).toContain('|MS|');
        stop();
    });

    test('sem ninguém olhando, interromper cancela a consulta', async () => {
        espera = new Promise(() => {});
        const controller = new AbortController();
        const running = preparar(turmas('MS'), controller.signal);
        await Bun.sleep(5);
        controller.abort();
        await running.catch(() => {});
        const { queryKey } = wrappedQueryOptions(client, user, period, false);
        expect(client.getQueryState(queryKey)?.fetchStatus).toBe('idle');
        expect(client.getQueryData(queryKey)).toBeUndefined();
    });
});
