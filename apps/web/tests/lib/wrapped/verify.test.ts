import type { Middleware } from 'openapi-fetch';

import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Wrapped } from '#/lib/wrapped/types';
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { periodFromKey } from '#/lib/wrapped/period';
import { classroomsSignature, verifyWrapped, wrappedQueryKey } from '#/lib/wrapped/use-wrapped';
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
});
