import { afterEach, describe, expect, test } from 'bun:test';

import { savedPage } from '#/integrations/offline/pwa';

const original = globalThis.caches;
afterEach(() => {
    globalThis.caches = original;
});

const open = async (path: string, saved: string[]) => {
    globalThis.caches = {
        match: async (key: string) => (saved.includes(key) ? new Response(key) : undefined)
    } as unknown as CacheStorage;
    const response = await savedPage({
        request: new Request(new URL(path, 'https://followw.test'))
    });
    return response?.text();
};

describe('página entregue sem internet', () => {
    test('usa a própria página quando ela está guardada', async () => {
        expect(await open('/turmas', ['/', '/ru', '/turmas'])).toBe('/turmas');
        expect(await open('/ru?data=2027-01-01', ['/', '/ru', '/turmas'])).toBe('/ru');
        expect(await open('/', ['/', '/turmas'])).toBe('/');
    });

    test('sem ela, usa a página de cima e, por último, a Início', async () => {
        expect(await open('/turmas/123', ['/', '/turmas'])).toBe('/turmas');
        expect(await open('/calendario', ['/', '/turmas'])).toBe('/');
        expect(await open('/calendario', [])).toBeUndefined();
    });
});
