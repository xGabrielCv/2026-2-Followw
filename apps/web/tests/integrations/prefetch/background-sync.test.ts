import type { Middleware } from 'openapi-fetch';

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, spyOn, test } from 'bun:test';

import type { UserProfile } from '#/queries/me';

import { runBackgroundSync, syncPause } from '#/integrations/prefetch/background-sync';
import { periodFromKey } from '#/lib/wrapped/period';
import { allClassroomsQueryOptions, classroomsQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';
import { ApiError } from '#/queries/errors';
import { internshipsQueryOptions } from '#/queries/internships';

const turma = (id: string, current: boolean, semester = '2026.2') => ({
    id,
    number: '01',
    semester,
    current,
    professors: [],
    subject: { code: id, name: id }
});

function respond(url: URL) {
    if (url.pathname.endsWith('/classrooms'))
        return Response.json(
            url.search.includes('all')
                ? [turma('T1', true), turma('OLD', false, '2025.2')]
                : [turma('T1', true)]
        );
    if (url.pathname.endsWith('/news')) return Response.json({ items: [] });
    if (url.pathname.endsWith('/teaching-plan')) return Response.json(null);
    return Response.json([]);
}

describe('carregamento em segundo plano', () => {
    test('remove listener ao terminar pausa e ao cancelar', async () => {
        const controller = new AbortController();
        const added = spyOn(controller.signal, 'addEventListener');
        const removed = spyOn(controller.signal, 'removeEventListener');
        await syncPause(1, controller.signal);
        const pending = syncPause(5000, controller.signal);
        controller.abort();
        await pending;
        await syncPause(5000, controller.signal);
        expect(added).toHaveBeenCalledTimes(2);
        expect(removed).toHaveBeenCalledTimes(2);
        added.mockRestore();
        removed.mockRestore();
    });
    test('busca na ordem de urgência, um passo por vez, e pula o que está fresco', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const order: string[] = [];
        let active = 0;
        let maxActive = 0;
        const middleware: Middleware = {
            async onRequest({ request }) {
                active++;
                maxActive = Math.max(maxActive, active);
                const url = new URL(request.url);
                order.push(url.pathname.replace('/api', '') + url.search);
                await Bun.sleep(2);
                active--;
                return respond(url);
            }
        };
        apiClient.use(middleware);
        try {
            const log = await runBackgroundSync(client, new AbortController().signal, {
                internships: false
            });
            expect(order).toEqual([
                '/classrooms',
                '/classrooms?semester=all',
                '/classrooms/T1/frequency',
                // as notícias saem das postagens já salvas: nada de /posts/news
                '/classrooms/T1/posts',
                '/classrooms/T1/members',
                '/classrooms/T1/teaching-plan',
                '/classrooms/OLD/statistics'
            ]);
            expect(maxActive).toBe(1);
            expect(log.every((step) => step.ok)).toBe(true);

            order.length = 0;
            const again = await runBackgroundSync(client, new AbortController().signal, {
                internships: false
            });
            // tudo fresco no cache: nada vai à rede
            expect(order).toEqual([]);
            expect(again.every((step) => step.cached)).toBe(true);
        } finally {
            apiClient.eject(middleware);
            client.clear();
        }
    });

    test('com o SIGAA fora do ar, tenta uma vez por passo e desiste depois de três seguidos', async () => {
        // a repetição padrão do app vale para o que está na tela, não para o que ninguém pediu
        const client = new QueryClient({
            defaultOptions: { queries: { retry: 2, retryDelay: 1 } }
        });
        const current = ['T1', 'T2', 'T3', 'T4', 'T5'].map((id) => turma(id, true));
        client.setQueryData(classroomsQueryOptions.queryKey, current);
        client.setQueryData(allClassroomsQueryOptions.queryKey, current);
        const asked: string[] = [];
        const middleware: Middleware = {
            onRequest({ request }) {
                asked.push(new URL(request.url).pathname.replace('/api', ''));
                throw new ApiError(502, 'SIGAA is unavailable');
            }
        };
        apiClient.use(middleware);
        try {
            const log = await runBackgroundSync(client, new AbortController().signal);
            expect(asked).toEqual([
                '/classrooms/T1/frequency',
                '/classrooms/T2/frequency',
                '/classrooms/T3/frequency'
            ]);
            expect(log.slice(2).map((step) => step.outcome)).toEqual([
                'unavailable',
                'unavailable',
                'unavailable'
            ]);
        } finally {
            apiClient.eject(middleware);
            client.clear();
        }
    });

    test('quem só olha o que já está salvo não faz o pedido se repetir', async () => {
        const client = new QueryClient({
            defaultOptions: { queries: { retry: 2, retryDelay: 1, staleTime: Infinity } }
        });
        client.setQueryData(classroomsQueryOptions.queryKey, []);
        client.setQueryData(allClassroomsQueryOptions.queryKey, []);
        let asked = 0;
        const middleware: Middleware = {
            onRequest() {
                asked += 1;
                throw new ApiError(502, 'SIGAA is unavailable');
            }
        };
        apiClient.use(middleware);
        const observer = new QueryObserver(client, {
            ...internshipsQueryOptions,
            enabled: false
        });
        const leave = observer.subscribe(() => {});
        try {
            await runBackgroundSync(client, new AbortController().signal);
            expect(asked).toBe(1);
        } finally {
            leave();
            apiClient.eject(middleware);
            client.clear();
        }
    });

    test('para quando o app fecha', async () => {
        const controller = new AbortController();
        controller.abort();
        expect(await runBackgroundSync(new QueryClient(), controller.signal)).toEqual([]);
    });

    test('prepara o Wrapped em segundo plano após aquecer o cache e pula quando já está completo', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const period = periodFromKey('2026')!;
        const user = {
            registration: '251000000',
            name: 'Estudante Teste',
            bio: null,
            course: null,
            entry_semester: '2025.1',
            unit: null,
            photo: null,
            integralization: null,
            workload: null,
            period_max_workload: null,
            ira: null,
            mp: null,
            level: 'Graduação'
        } as UserProfile;
        const calls: string[] = [];
        const middleware: Middleware = {
            async onRequest({ request }) {
                const url = new URL(request.url);
                calls.push(url.pathname.replace('/api', '') + url.search);
                if (url.pathname.endsWith('/classrooms')) {
                    return Response.json(
                        url.search.includes('all')
                            ? [{ ...turma('T1', false, '2026.2'), status: 'concluido' }]
                            : []
                    );
                }
                if (url.pathname.endsWith('/frequency')) {
                    return Response.json({ lessons: [] });
                }
                if (url.pathname.endsWith('/members')) {
                    return Response.json({ students: [], professors: [] });
                }
                if (url.pathname.endsWith('/statistics')) {
                    return Response.json([]);
                }
                if (url.pathname.endsWith('/teaching-plan')) return Response.json(null);
                return Response.json([]);
            }
        };
        apiClient.use(middleware);
        try {
            const first = await runBackgroundSync(client, new AbortController().signal, {
                internships: false,
                wrapped: { user, period, withClassmates: false }
            });
            const wrappedStep = first.find((step) => step.name === 'wrapped 2026');
            expect(wrappedStep?.ok).toBe(true);
            expect(wrappedStep?.cached).toBe(false);
            expect(calls.filter((item) => item === '/classrooms?semester=all').length).toBe(1);

            calls.length = 0;
            const second = await runBackgroundSync(client, new AbortController().signal, {
                internships: false,
                wrapped: { user, period, withClassmates: false }
            });
            const wrappedAgain = second.find((step) => step.name === 'wrapped 2026');
            expect(wrappedAgain?.ok).toBe(true);
            expect(wrappedAgain?.cached).toBe(true);
            expect(calls).toEqual([]);
        } finally {
            apiClient.eject(middleware);
            client.clear();
        }
    });
});
