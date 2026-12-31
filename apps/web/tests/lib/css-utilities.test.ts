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

test('no iPhone, tocar num campo não amplia a página', async () => {
    // o Safari amplia quando a letra do campo tem menos de 16px, e a escala padrão do app dá 14,4
    const files = ['../../src/styles.css', '../../../api/api/modules/admin/dashboard.css'];
    const sheets = await Promise.all(
        files.map((path) => Bun.file(new URL(path, import.meta.url)).text())
    );
    for (const css of sheets) {
        const rule =
            /^@supports \(-webkit-touch-callout: none\) \{\s*input,\s*select,\s*textarea \{([^}]*)\}/m.exec(
                css
            );
        expect(rule?.[1]).toContain('16px');
        // dentro de uma camada, o tamanho pedido pela classe do campo venceria
        const before = css.slice(0, rule?.index);
        expect(before.split('{').length).toBe(before.split('}').length);
    }
});
