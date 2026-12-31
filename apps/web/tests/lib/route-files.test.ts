import { expect, test } from 'bun:test';

/**
 * O roteador separa em outro arquivo só o que a rota usa em `component`. Qualquer outra coisa
 * exportada dali fica no JS da primeira visita, com tudo o que ela importa.
 */
test('arquivo de rota exporta só Route', async () => {
    const root = new URL('../../src/routes/', import.meta.url);
    const extra: string[] = [];
    for await (const path of new Bun.Glob('**/*.tsx').scan(Bun.fileURLToPath(root))) {
        const source = await Bun.file(new URL(encodeURI(path.replaceAll('\\', '/')), root)).text();
        for (const [, name] of source.matchAll(
            /^export (?:async )?(?:function|const|class) (\w+)/gm
        ))
            if (name !== 'Route') extra.push(`${path}: ${name}`);
    }
    expect(extra).toEqual([]);
});
