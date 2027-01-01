import { afterEach, expect, test } from 'bun:test';

import { explain, request } from '#/lib/seat-monitor';

const realFetch = globalThis.fetch;
afterEach(() => void Object.assign(globalThis, { fetch: realFetch }));

const failure = () => request('/test', { method: 'POST', body: {} }).catch(explain);

test('sem conexão, o monitor explica em português', async () => {
    Object.assign(globalThis, { fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(await failure()).toBe('Sem conexão. Confira a internet e tente de novo.');
});

test('o que o servidor e o app explicam aparece como está; o que o navegador diz em inglês, não', async () => {
    Object.assign(globalThis, {
        fetch: async () => Response.json({ detail: 'O monitor está fechado.' }, { status: 409 })
    });
    expect(await failure()).toBe('O monitor está fechado.');
    expect(explain(new Error('As notificações estão bloqueadas.'))).toBe(
        'As notificações estão bloqueadas.'
    );
    const refused = new DOMException('Registration failed - push service error', 'AbortError');
    expect(explain(refused)).toStartWith('O navegador não conseguiu concluir.');
});
