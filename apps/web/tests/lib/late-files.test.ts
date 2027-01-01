import { Glob } from 'bun';
import { expect, test } from 'bun:test';

const source = new URL('../../src/', import.meta.url);
const files = [...new Glob('**/*.{ts,tsx}').scanSync(Bun.fileURLToPath(source))].map((path) =>
    path.replaceAll('\\', '/')
);
const texts = await Promise.all(
    files.map(async (path) => [path, await Bun.file(new URL(path, source)).text()] as const)
);

test('janela ou gráfico carregado depois não entra junto com a página por outro caminho', () => {
    const late = new Set(
        texts.flatMap(([, text]) =>
            [...text.matchAll(/import\(\s*'(#\/components\/[^']+)'\s*\)/g)].map(([, name]) => name)
        )
    );
    // um import comum do mesmo arquivo, em qualquer lugar, desfaz a separação sem dar erro
    const early = texts.flatMap(([path, text]) =>
        [...text.matchAll(/^(?:import|export)\s(?!type\s)[^;]*?from\s'(#\/[^']+)';/gm)]
            .filter(([, name]) => late.has(name))
            .map(([, name]) => `${path} importa ${name}`)
    );
    expect(late).toContain('#/components/profile/AccountWindow');
    expect(early).toEqual([]);
});

test('todo arquivo carregado depois tem plano B para quando não baixa', () => {
    // o `lazy` puro troca a página inteira pela tela de erro; `late` pede o que mostrar no lugar
    const bare = texts
        .filter(([path, text]) => path !== 'components/late.tsx' && /\blazy\(/.test(text))
        .map(([path]) => path);
    expect(bare).toEqual([]);
});
