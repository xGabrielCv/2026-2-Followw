import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { resetAdmin, setupOwner } from './helpers/admin';
import { login, ready } from './helpers/student';
import { expect, test, type Page } from './helpers/test';

// o verificador já vem com o Lighthouse
const fromHere = createRequire(import.meta.url);
const AXE = readFileSync(
    createRequire(fromHere.resolve('lighthouse')).resolve('axe-core/axe.min.js'),
    'utf8'
);
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// experimental: compara letra a letra e recusa nome que diz o mesmo que a tela em outra ordem
const IGNORED = { 'label-content-name-mismatch': { enabled: false } };

const SCREENS = [
    '/',
    '/achados-e-perdidos',
    '/avaliacoes',
    '/buscar?q=MAT0025',
    '/calendario',
    '/comparar-cursos',
    '/comunidade',
    '/cursos/1',
    '/cursos/1/estatisticas',
    '/equivalencias',
    '/estagios',
    '/estatisticas',
    '/faltas',
    '/formatura',
    '/formatura/mapa-do-fluxo',
    '/grupos',
    '/guias',
    '/guias/novo',
    '/mais',
    '/materiais',
    '/mural-unb',
    '/perfil',
    '/perfil?conta=curso',
    '/perfil?conta=documentos',
    '/perfil?conta=retrospectivas',
    '/perfil?conta=estatisticas',
    '/perfil?conta=aparencia',
    '/perfil?conta=dados',
    '/perfil/dados',
    '/perfil/simulador',
    '/privacidade',
    '/professores/1000001',
    '/recap',
    '/ru',
    '/simulador',
    '/simulador-pas',
    '/suporte',
    '/turmas',
    '/turmas/AAA',
    '/wrapped'
];

interface Violation {
    id: string;
    nodes: { html: string }[];
}

/** O que o axe recusa na tela, com um exemplo de cada. */
async function problems(page: Page) {
    await page.evaluate(AXE);
    // botão acendendo ou apagando ainda não tem a cor final
    await page.evaluate(async () => {
        const fading = document.getAnimations().filter((item) => item instanceof CSSTransition);
        await Promise.allSettled(fading.map((item) => item.finished));
    });
    const found = await page.evaluate<Violation[]>(
        `axe.run({ runOnly: ${JSON.stringify(RULES)}, rules: ${JSON.stringify(IGNORED)} }).then(({ violations }) => violations)`
    );
    return found.map(({ id, nodes }) => `${id}: ${nodes[0].html.slice(0, 160)}`);
}

/* oxlint-disable no-await-in-loop -- uma tela de cada vez, para saber de quem é o problema */
for (const colorScheme of ['light', 'dark'] as const)
    test(`telas do aluno passam no verificador de acessibilidade (${colorScheme})`, async ({
        page
    }) => {
        test.setTimeout(300_000);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await login(page);
        const found: Record<string, string[]> = {};
        for (const path of SCREENS) {
            await page.goto(path);
            await ready(page);
            await page.waitForLoadState('networkidle');
            const here = await problems(page);
            if (here.length > 0) found[path] = here;
        }
        expect(found).toEqual({});
    });

test('telas do painel passam no verificador de acessibilidade', async ({ page }) => {
    test.setTimeout(300_000);
    resetAdmin();
    await setupOwner(page);
    await page.goto('/api/admin');
    await expect(page.locator('#app')).toHaveClass('ready');
    const views = page.locator('nav [data-view]:not([hidden])');
    const found: Record<string, string[]> = {};
    for (let index = 0; index < (await views.count()); index++) {
        const name = (await views.nth(index).getAttribute('data-view'))!;
        await views.nth(index).evaluate((button: HTMLElement) => button.click());
        await expect(page.locator('#main')).toHaveAttribute('data-view', name);
        const here = await problems(page);
        if (here.length > 0) found[name] = here;
    }
    expect(found).toEqual({});
    resetAdmin();
});
/* oxlint-enable no-await-in-loop */
