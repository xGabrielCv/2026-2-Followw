import type { Middleware } from 'openapi-fetch';

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Wrapped } from '#/lib/wrapped/types';
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { periodFromKey } from '#/lib/wrapped/period';
import {
    classroomsSignature,
    mapWithLimit,
    verifyWrapped,
    wrappedQueryKey
} from '#/lib/wrapped/use-wrapped';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';

const period = periodFromKey('2026');
if (!period) throw new Error('período inválido');
const user = { registration: '1' } as UserProfile;

const turma = (id: string, grade: string | null): Classroom =>
    ({ id, semester: '2026.1', status: 'enrolled', grade }) as unknown as Classroom;

let client: QueryClient;
let middleware: Middleware;
let lista: Classroom[];
let pedidos: string[];
const key = [...wrappedQueryKey('1', '2026'), true] as const;

beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    pedidos = [];
    lista = [turma('a', 'SS'), turma('b', null)];
    middleware = {
        onRequest: ({ request }) => {
            pedidos.push(new URL(request.url).pathname);
            return Response.json(lista);
        }
    };
    apiClient.use(middleware);
});
afterEach(() => {
    client.clear();
    apiClient.eject(middleware);
});

const salvo = () =>
    client.setQueryData(key, { signature: classroomsSignature(lista), year: 2026 } as Wrapped);

describe('verificação leve do Wrapped salvo', () => {
    test('limita preparações simultâneas e mantém a ordem de entrada', async () => {
        let active = 0;
        let peak = 0;
        const result = await mapWithLimit([3, 2, 1, 0], 2, async (value) => {
            peak = Math.max(peak, ++active);
            await Promise.resolve();
            active -= 1;
            return value * 10;
        });
        expect(peak).toBe(2);
        expect(result).toEqual([30, 20, 10, 0]);
    });

    test('a assinatura muda quando um professor lança a menção', () => {
        const antes = classroomsSignature([turma('a', 'SS'), turma('b', null)]);
        const depois = classroomsSignature([turma('a', 'SS'), turma('b', 'MS')]);
        expect(antes).not.toBe(depois);
        // a ordem em que as turmas chegam não importa
        expect(classroomsSignature([turma('b', null), turma('a', 'SS')])).toBe(antes);
    });

    test('sem nada salvo não consulta nada', async () => {
        expect(await verifyWrapped(client, user, period, true, true)).toBe(false);
        expect(pedidos).toEqual([]);
    });

    test('sem mudança, relê só a lista de turmas e não recalcula', async () => {
        salvo();
        expect(await verifyWrapped(client, user, period, true, true)).toBe(false);
        expect(pedidos).toHaveLength(1);
        expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    });

    test('com menção nova, refaz o Wrapped em segundo plano', async () => {
        let refeito = 0;
        client.setQueryDefaults(key, {
            queryFn: () => {
                refeito += 1;
                return { signature: classroomsSignature(lista), year: 2026 } as Wrapped;
            }
        });
        salvo();
        lista = [turma('a', 'SS'), turma('b', 'MS')];
        expect(await verifyWrapped(client, user, period, true, true)).toBe(true);
        expect(refeito).toBe(1);
        expect(client.getQueryData<Wrapped>(key)?.signature).toContain('b|MS');
    });
    test('refaz cache incompleto mesmo com as mesmas turmas e menções', async () => {
        const provisional = {
            signature: classroomsSignature(lista),
            year: 2026,
            incomplete: true
        } as Wrapped;
        client.setQueryDefaults(key, { queryFn: () => ({ ...provisional, incomplete: false }) });
        client.setQueryData(key, provisional);
        expect(await verifyWrapped(client, user, period, true, true)).toBe(true);
        expect(pedidos).toHaveLength(1);
        expect(client.getQueryData<Wrapped>(key)?.incomplete).toBe(false);
    });

    test('reaproveita a lista recém-carregada ao abrir a retrospectiva', async () => {
        salvo();
        client.setQueryData(allClassroomsQueryOptions.queryKey, lista);
        expect(await verifyWrapped(client, user, period, true)).toBe(false);
        expect(pedidos).toEqual([]);
    });

    test('duas verificações do mesmo resultado compartilham o intervalo de espera', async () => {
        salvo();
        await Promise.all([
            verifyWrapped(client, user, period, true),
            verifyWrapped(client, user, period, true)
        ]);
        expect(pedidos).toHaveLength(1);
    });
});
