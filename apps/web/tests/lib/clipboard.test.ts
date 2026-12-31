import { afterEach, describe, expect, test } from 'bun:test';

import { copyText } from '#/lib/clipboard';

const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const withClipboard = (value: unknown) =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value });

describe('copiar', () => {
    afterEach(() => {
        if (original) Object.defineProperty(navigator, 'clipboard', original);
        else Reflect.deleteProperty(navigator, 'clipboard');
    });

    test('só diz que copiou quando copiou', async () => {
        const copied: string[] = [];
        withClipboard({ writeText: async (text: string) => void copied.push(text) });
        expect(await copyText('ABC')).toBe(true);
        expect(copied).toEqual(['ABC']);

        withClipboard({ writeText: () => Promise.reject(new Error('negado')) });
        expect(await copyText('ABC')).toBe(false);
        // página sem HTTPS
        withClipboard(undefined);
        expect(await copyText('ABC')).toBe(false);
    });
});
