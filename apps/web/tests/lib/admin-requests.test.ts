import { afterEach, beforeEach, expect, test } from 'bun:test';

import { useDom } from '../helpers/dom';

useDom('http://localhost/api/admin');

type Pending = { path: string; method: string; answer: (body: unknown) => void };
let pending: Pending[];
const realFetch = globalThis.fetch;
beforeEach(() => {
    pending = [];
    const slow = (url: string, { method = 'GET', signal }: RequestInit = {}) =>
        new Promise<Response>((resolve, reject) => {
            signal?.addEventListener('abort', () =>
                reject(new DOMException('signal is aborted', 'AbortError'))
            );
            pending.push({
                path: url.replace('/api/admin/api', ''),
                method,
                answer: (body) => resolve(Response.json(body))
            });
        });
    Object.assign(globalThis, { fetch: slow });
});
afterEach(() => void Object.assign(globalThis, { fetch: realFetch }));

const core = () =>
    import(new URL('../../../api/api/modules/admin/dashboard-core.js', import.meta.url).href);
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

test('dois toques em enviar fazem um pedido só, e o próximo envio igual volta a valer', async () => {
    const { call } = await core();
    const reply = { method: 'POST', body: '{"message":"Resolvido"}' };
    const taps = [call('/tickets/7/reply', reply), call('/tickets/7/reply', reply)];
    const other = call('/tickets/8/reply', reply);
    expect(pending.map(({ path }) => path)).toEqual(['/tickets/7/reply', '/tickets/8/reply']);
    for (const { answer } of pending) answer({ ok: true });
    expect(await Promise.all([...taps, other])).toHaveLength(3);

    void call('/tickets/7/reply', reply);
    expect(pending).toHaveLength(3);
});

test('tocar em outro item antes de o primeiro chegar abre só o último', async () => {
    const { callDetail } = await core();
    const opened: string[] = [];
    const failed: string[] = [];
    for (const id of ['a', 'b'])
        callDetail(`/content/review/${id}`).then(
            () => opened.push(id),
            (error: Error) => failed.push(error.message)
        );
    pending[1].answer({});
    await settled();
    pending[0].answer({});
    await settled();
    expect(opened).toEqual(['b']);
    // o cancelamento não vira aviso vermelho em inglês
    expect(failed).toEqual([]);
});

test('sem conexão, o aviso é em português e não manda repetir às cegas um envio', async () => {
    const { call } = await core();
    const message = (sent: Promise<unknown>) => sent.catch((error: Error) => error.message);
    Object.assign(globalThis, {
        fetch: () => Promise.reject(new TypeError('Failed to fetch'))
    });
    expect(await message(call('/overview'))).toBe(
        'Sem conexão com o servidor. Confira a internet e tente de novo.'
    );
    expect(await message(call('/texts/a', { method: 'PUT', body: '{}' }))).toContain(
        'Atualize a tela para ver se a mudança foi feita'
    );
    // rede pública que responde com a própria página no lugar do servidor
    Object.assign(globalThis, { fetch: async () => new Response('<h1>Wi-Fi</h1>') });
    expect(await message(call('/overview'))).toContain('Sem conexão');
});
