import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { Ticket } from '#/queries/support';

import { TicketThread } from '#/components/support/TicketThread';
import { ApiError } from '#/queries/errors';
import { ownTickets, ticketQueryOptions } from '#/queries/support';

import { useDom } from '../../helpers/dom';

const dom = useDom();
const id = '00000000-0000-4000-8000-000000000001';
const own = { id, number: 7, key: 'chave', title: 'Erro', createdAt: '2026-11-17', seen: 0 };
const ticket = {
    id,
    number: 7,
    title: 'Erro ao abrir turma',
    category: 'bug',
    status: 'open',
    created_at: '2026-11-17T12:00:00Z',
    message_count: 0,
    messages: []
} as unknown as Ticket;

beforeEach(() => ownTickets.set([own]));
afterEach(() => {
    dom.testing.cleanup();
    ownTickets.set([]);
});

function open(failure: unknown, saved?: Ticket) {
    const client = new QueryClient();
    const options = ticketQueryOptions(id, 'chave');
    // a consulta do app, só com a resposta trocada pela falha
    client.setQueryDefaults(options.queryKey, { retry: false });
    if (saved) client.setQueryData(options.queryKey, saved, { updatedAt: 1 });
    const realFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(
        async () => {
            if (failure instanceof ApiError)
                return Response.json({ detail: 'x' }, { status: failure.status });
            throw failure;
        },
        { preconnect: () => {} }
    );
    const page = dom.testing.render(
        <QueryClientProvider client={client}>
            <TicketThread id={id} secret="chave" />
        </QueryClientProvider>
    );
    return { page, restore: () => (globalThis.fetch = realFetch) };
}

test('sem rede ou com o servidor fora, a chave do chamado não corre risco', async () => {
    const { page, restore } = open(new ApiError(500, 'x'));
    try {
        await page.findByText('Tentar novamente');
        expect(page.queryByText('Remover deste aparelho')).toBeNull();
        expect(ownTickets.getSnapshot()).toHaveLength(1);
    } finally {
        restore();
    }
});

test('a conversa já aberta continua na tela quando a atualização falha', async () => {
    const { page, restore } = open(new TypeError('offline'), ticket);
    try {
        await page.findByText(/Não foi possível atualizar o chamado/);
        expect(page.getByText('Erro ao abrir turma')).toBeTruthy();
    } finally {
        restore();
    }
});

test('chave trocada ou chamado apagado: aí sim dá para remover do aparelho', async () => {
    const { page, restore } = open(new ApiError(404, 'x'), ticket);
    try {
        dom.testing.fireEvent.click(await page.findByText('Remover deste aparelho'));
        expect(ownTickets.getSnapshot()).toHaveLength(0);
    } finally {
        restore();
    }
});
