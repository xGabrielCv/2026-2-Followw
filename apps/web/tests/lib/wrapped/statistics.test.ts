import type { Middleware } from 'openapi-fetch';

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { loadClosedStatistics } from '#/lib/wrapped/use-wrapped';
import { classroomStatisticsQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';

const turma = (id: string) => ({ id, semester: '2025.2', current: false }) as unknown as Classroom;
const INDICE = [
    { situation: 'aprovado', percentage: 80 },
    { situation: 'reprovado', percentage: 20 }
];

let client: QueryClient;
let middleware: Middleware;
let pedidos: string[];
let resposta: () => Response;

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    pedidos = [];
    resposta = () => Response.json([]);
    middleware = {
        onRequest: ({ request }) => {
            pedidos.push(
                `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`
            );
            return resposta();
        }
    };
    apiClient.use(middleware);
});
afterEach(() => {
    client.clear();
    apiClient.eject(middleware);
});

describe('índices públicos das turmas encerradas', () => {
    test('uma só consulta para tudo o que falta, e o resultado vai para o cache de cada turma', async () => {
        resposta = () =>
            Response.json([
                { classroom_id: 'a', shares: INDICE, source: 'servidor' },
                { classroom_id: 'b', shares: INDICE, source: 'servidor' }
            ]);
        const result = await loadClosedStatistics(client, '1', [turma('a'), turma('b')]);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0]).toContain('/classrooms/statistics');
        expect(pedidos[0]).toContain('ids=a');
        expect(pedidos[0]).toContain('ids=b');
        expect(result?.get('a')).toEqual(INDICE);
        expect(client.getQueryData(classroomStatisticsQueryOptions('b').queryKey)).toEqual(INDICE);
    });

    test('o que já está no aparelho não é pedido de novo', async () => {
        client.setQueryData(classroomStatisticsQueryOptions('a').queryKey, INDICE);
        resposta = () => Response.json([{ classroom_id: 'b', shares: INDICE, source: 'sigaa' }]);
        const result = await loadClosedStatistics(client, '1', [turma('a'), turma('b')]);
        expect(pedidos).toHaveLength(1);
        expect(pedidos[0]).not.toContain('ids=a');
        expect(result?.size).toBe(2);

        pedidos.length = 0;
        await loadClosedStatistics(client, '1', [turma('a'), turma('b')]);
        expect(pedidos).toHaveLength(0);
    });

    test('o parcial vale por um dia e depois é lido de novo; o consolidado não', async () => {
        const PARCIAL = [
            { situation: 'aprovado', percentage: 10 },
            { situation: 'matriculado', percentage: 90 }
        ];
        const { queryKey } = classroomStatisticsQueryOptions('a');
        const ontem = Date.now() - 25 * 60 * 60_000;
        resposta = () => Response.json([{ classroom_id: 'a', shares: INDICE, source: 'servidor' }]);

        client.setQueryData(queryKey, PARCIAL);
        await loadClosedStatistics(client, '1', [turma('a')]);
        expect(pedidos).toHaveLength(0);

        client.setQueryData(queryKey, PARCIAL, { updatedAt: ontem });
        const result = await loadClosedStatistics(client, '1', [turma('a')]);
        expect(pedidos).toHaveLength(1);
        expect(result?.get('a')).toEqual(INDICE);

        client.setQueryData(queryKey, INDICE, { updatedAt: ontem });
        await loadClosedStatistics(client, '1', [turma('a')]);
        expect(pedidos).toHaveLength(1);
    });

    test('índice vazio não é guardado para sempre', async () => {
        resposta = () => Response.json([{ classroom_id: 'a', shares: [], source: 'sigaa' }]);
        const result = await loadClosedStatistics(client, '1', [turma('a')]);
        expect(result?.has('a')).toBe(false);
        expect(client.getQueryData(classroomStatisticsQueryOptions('a').queryKey)).toBeUndefined();
    });

    test('a turma que ficou fora do lote é tentada de novo sozinha', async () => {
        resposta = () =>
            pedidos.length === 1
                ? Response.json([{ classroom_id: 'b', shares: INDICE, source: 'servidor' }])
                : Response.json(INDICE);
        const result = await loadClosedStatistics(client, '1', [turma('a'), turma('b')]);
        expect(pedidos).toHaveLength(2);
        expect(pedidos[1]).toContain('/classrooms/a/statistics');
        expect(result?.get('a')).toEqual(INDICE);
    });

    test('sem compartilhamento ligado, nada é liberado nos índices públicos', async () => {
        resposta = () => Response.json([{ classroom_id: 'a', shares: INDICE, source: 'sigaa' }]);
        await loadClosedStatistics(client, '1', [turma('a')]);
        await Promise.resolve();
        expect(pedidos.some((pedido) => pedido.includes('statistics-sharing'))).toBe(false);
    });

    test('falha na consulta em lote devolve null para cada turma cair na individual', async () => {
        resposta = () => new Response('erro', { status: 502 });
        expect(await loadClosedStatistics(client, '1', [turma('a')])).toBeNull();
    });
});
