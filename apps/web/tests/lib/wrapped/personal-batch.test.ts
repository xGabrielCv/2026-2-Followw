import type { Middleware } from 'openapi-fetch';

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { prefetchPersonal } from '#/lib/wrapped/use-wrapped';
import { classroomFrequencyQueryOptions, classroomMembersQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';

const turma = (id: string) => ({ id, semester: '2026.1', current: false }) as unknown as Classroom;
const VIEW = { lessons: [], progress: { taught: 1, total: 2, percentage: 50 } };
const MEMBERS = { students: [], monitors: [], professors: [] };

let client: QueryClient;
let middleware: Middleware;
let pedidos: string[];
let falhar: string | null;

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    pedidos = [];
    falhar = null;
    middleware = {
        onRequest: ({ request }) => {
            const url = new URL(request.url);
            pedidos.push(url.pathname);
            if (falhar && url.pathname.endsWith(falhar)) return new Response('x', { status: 502 });
            const ids = url.searchParams.getAll('ids');
            if (url.pathname.endsWith('/frequencies')) {
                return Response.json(ids.map((id) => ({ classroom: { id }, frequency: VIEW })));
            }
            return Response.json(ids.map((id) => ({ classroom_id: id, members: MEMBERS })));
        }
    };
    apiClient.use(middleware);
});
afterEach(() => {
    client.clear();
    apiClient.eject(middleware);
});

describe('frequência e colegas em lote', () => {
    test('duas consultas para todas as turmas, e o cache individual fica preenchido', async () => {
        await prefetchPersonal(client, [turma('a'), turma('b'), turma('c')], true);
        expect(pedidos.toSorted()).toEqual([
            '/api/classrooms/frequencies',
            '/api/classrooms/members'
        ]);
        expect(client.getQueryData(classroomFrequencyQueryOptions('c').queryKey)).toEqual(VIEW);
        expect(client.getQueryData(classroomMembersQueryOptions('b').queryKey)).toEqual(MEMBERS);
    });

    test('sem colegas ligados, a lista de colegas nem é pedida', async () => {
        await prefetchPersonal(client, [turma('a'), turma('b')], false);
        expect(pedidos).toEqual(['/api/classrooms/frequencies']);
    });

    test('o que já está fresco no aparelho não é pedido de novo', async () => {
        client.setQueryData(classroomFrequencyQueryOptions('a').queryKey, VIEW as never);
        await prefetchPersonal(client, [turma('a'), turma('b'), turma('c')], false);
        const url = pedidos.length;
        expect(url).toBe(1);
        await prefetchPersonal(client, [turma('a'), turma('b'), turma('c')], false);
        expect(pedidos).toHaveLength(1);
    });

    test('falha no lote não derruba: cada turma cai na consulta individual', async () => {
        falhar = '/frequencies';
        await prefetchPersonal(client, [turma('a'), turma('b')], true);
        expect(client.getQueryData(classroomFrequencyQueryOptions('a').queryKey)).toBeUndefined();
        expect(client.getQueryData(classroomMembersQueryOptions('a').queryKey)).toEqual(MEMBERS);
    });

    test('uma turma só usa a consulta individual', async () => {
        await prefetchPersonal(client, [turma('a')], true);
        expect(pedidos).toEqual([]);
    });
});
