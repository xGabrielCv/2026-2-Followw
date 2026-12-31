import { expect, test } from 'bun:test';

/**
 * O Tailwind ignora em silêncio uma classe que não existe. Foi assim que o anel de foco sumiu de
 * várias telas: a utilidade saiu do styles.css e as classes que a usavam continuaram no código.
 */
test('toda utilidade própria usada nas telas está definida no styles.css', async () => {
    const root = new URL('../../src/', import.meta.url);
    const css = await Bun.file(new URL('styles.css', root)).text();
    const defined = new Set([...css.matchAll(/@utility ([\w-]+)/g)].map(([, name]) => name));
    const used = new Set<string>();
    for await (const path of new Bun.Glob('**/*.tsx').scan(Bun.fileURLToPath(root))) {
        const source = await Bun.file(new URL(path.replaceAll('\\', '/'), root)).text();
        for (const [, name] of source.matchAll(
            /(?<=[\s'"`:])(focus-ring|no-scrollbar|viewport-dialog)(?=[\s'"`])/g
        ))
            used.add(name);
    }
    expect(used.has('focus-ring')).toBe(true);
    const plain = (name: string) => css.includes(`.${name} `) || css.includes(`.${name},`);
    expect([...used].filter((name) => !defined.has(name) && !plain(name))).toEqual([]);
});
