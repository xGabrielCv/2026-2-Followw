import type { Middleware } from 'openapi-fetch';

import { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, test } from 'bun:test';

import { classroomPostsQueryOptions } from '#/queries/classrooms';
import { apiClient } from '#/queries/client';
import { latestNewsQueryOptions } from '#/queries/posts';

let middleware: Middleware;
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(() => {
    if (middleware) apiClient.eject(middleware);
    client.clear();
});

test('calendário recebe avaliações e entregas sem repetir tarefas nem incluir tópicos', async () => {
    const task = { id: 'material:1', type: 'material', title: 'Entrega', ends_on: '2030-04-10' };
    middleware = {
        onRequest: ({ request }) =>
            new URL(request.url).pathname.endsWith('/posts')
                ? Response.json([
                      task,
                      task,
                      { ...task, type: 'topic' },
                      {
                          id: 'assessment:1',
                          type: 'assessment',
                          title: 'Prova',
                          starts_on: '2030-04-15',
                          starts_at: '2030-04-15T14:00:00'
                      }
                  ])
                : Response.json([{ id: 'one', subject: { code: 'ABC123' } }])
    };
    apiClient.use(middleware);
    const feed = await client.query(latestNewsQueryOptions);
    expect(feed.deadlines).toHaveLength(2);
    expect(feed.deadlines[0]).toMatchObject({
        kind: 'trabalho',
        date: '2030-04-10',
        classroomId: 'one'
    });
    expect(feed.deadlines[1]).toMatchObject({ kind: 'prova', time: '14:00' });
    // entram sozinhos nos lembretes da Início: a prova uma semana antes, a entrega três dias
    expect(feed.deadlines.map((entry) => entry.remind_days)).toEqual([3, 7]);
    expect(feed.items).toHaveLength(0);
});

test('falha da origem preserva notícia salva com aviso de atualização parcial', async () => {
    let fail = false;
    middleware = {
        onRequest: ({ request }) =>
            new URL(request.url).pathname.endsWith('/posts')
                ? fail
                    ? Response.json({ detail: 'Indisponível' }, { status: 502 })
                    : Response.json([
                          {
                              id: 'news:one',
                              type: 'news',
                              title: 'Notícia sintética',
                              published_on: '2026-11-09'
                          }
                      ])
                : Response.json([{ id: 'one' }])
    };
    apiClient.use(middleware);
    const first = await client.query(latestNewsQueryOptions);
    expect(first.items).toHaveLength(1);
    await client.invalidateQueries({ queryKey: classroomPostsQueryOptions('one').queryKey });
    fail = true;
    const next = await client.query({ ...latestNewsQueryOptions, staleTime: 0 });
    expect(next.items).toEqual(first.items);
    expect(next.partial).toBe(true);
});

test('falha sem cópia salva não vira notícia vazia atualizada', async () => {
    middleware = {
        onRequest: ({ request }) =>
            new URL(request.url).pathname.endsWith('/posts')
                ? Response.json({ detail: 'Indisponível' }, { status: 502 })
                : Response.json([{ id: 'one' }])
    };
    apiClient.use(middleware);
    let failed = false;
    try {
        await client.query(latestNewsQueryOptions);
    } catch {
        failed = true;
    }
    expect(failed).toBe(true);
});

/** Três turmas, em que só respondem as que `answers` aceitar; devolve quantos pedidos de postagens saíram. */
function classroomsAnswering(answers: (id: string) => boolean) {
    const calls = { posts: 0 };
    middleware = {
        onRequest: ({ request }) => {
            const path = new URL(request.url).pathname;
            if (!path.endsWith('/posts'))
                return Response.json(
                    ['a', 'b', 'c'].map((id) => ({ id, subject: { code: `ABC000${id}` } }))
                );
            calls.posts += 1;
            const id = path.split('/').at(-2) ?? '';
            return answers(id)
                ? Response.json([
                      {
                          id: `assessment:${id}`,
                          type: 'assessment',
                          title: `Prova ${id}`,
                          starts_on: '2030-04-15'
                      }
                  ])
                : Response.json({ detail: 'Indisponível' }, { status: 502 });
        }
    };
    apiClient.use(middleware);
    return calls;
}

test('uma turma que não responde não esconde as provas das outras', async () => {
    classroomsAnswering((id) => id !== 'b');
    const feed = await client.query(latestNewsQueryOptions);
    expect(feed.deadlines.map((entry) => entry.title)).toEqual(['Prova a', 'Prova c']);
    expect(feed.partial).toBe(true);
});

test('com todas fora do ar, falha sem multiplicar os pedidos ao SIGAA', async () => {
    const calls = classroomsAnswering(() => false);
    const retrying = new QueryClient({
        defaultOptions: { queries: { retry: 2, retryDelay: 0 } }
    });
    let failed = false;
    await retrying.query(latestNewsQueryOptions).catch(() => {
        failed = true;
    });
    retrying.clear();
    expect(failed).toBe(true);
    // três turmas, cada uma com o pedido e as duas repetições dela
    expect(calls.posts).toBe(9);
});
