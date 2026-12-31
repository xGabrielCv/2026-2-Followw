import { expect, test } from 'bun:test';
import deepmerge from 'deepmerge';

test.each(['target', 'source'])('deepmerge não modifica protótipo por chaves do %s', (side) => {
    const malicious: object = JSON.parse('{"__proto__":{"poisoned":true},"safe":{"value":1}}');
    const result =
        side === 'target' ? deepmerge(malicious, {}) : deepmerge(Object.create(null), malicious);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(false);
    expect(result).toMatchObject({ safe: { value: 1 } });
});

test('trocar de página com pressa no Safari não apaga os dados da página nova', async () => {
    // a correção é presa à versão: numa atualização da dependência, ela deixaria de valer em silêncio
    const code = await Bun.file(
        new URL(
            '../../node_modules/@tanstack/react-start-client/dist/esm/hydrateStart.js',
            import.meta.url
        )
    ).text();
    expect(code).not.toContain('finally(() => window.$_TSR?.h())');
});
