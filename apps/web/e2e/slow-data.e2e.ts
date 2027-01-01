import { login, ready } from './helpers/student';
import { expect, test, type Page } from './helpers/test';

// as telas em que algo chega depois; nas de turma, o que vem embaixo da aba muda com o conteúdo dela
const SCREENS = [
    '/',
    '/turmas',
    '/turmas/AAA',
    '/ru',
    '/buscar?q=MAT0025',
    '/calendario',
    '/mais',
    '/perfil',
    '/achados-e-perdidos',
    '/comunidade',
    '/cursos/1',
    '/estatisticas',
    '/faltas',
    '/formatura',
    '/formatura/checklist',
    '/grupos',
    '/guias',
    '/materiais',
    '/professores/1000001',
    '/simulador',
    '/suporte'
];

// no celular mais estreito, estas têm textos que ocupam uma linha a mais quando chegam
const PHONES = [
    { width: 390, height: 844, screens: SCREENS },
    { width: 320, height: 568, screens: ['/cursos/1', '/formatura'] }
];

/** Volta ao aparelho de quem nunca abriu o app, só com os lembretes silenciados. */
async function forget(page: Page) {
    await page.goto('/manifest.json');
    await page.evaluate(async () => {
        const reminders = localStorage.getItem('followw:update-popups');
        localStorage.clear();
        if (reminders) localStorage.setItem('followw:update-popups', reminders);
        const names = (await indexedDB.databases()).flatMap(({ name }) => name ?? []);
        await Promise.all(
            names.map(
                (name) =>
                    new Promise((resolve) => {
                        const request = indexedDB.deleteDatabase(name);
                        request.addEventListener('success', resolve);
                        request.addEventListener('error', resolve);
                        request.addEventListener('blocked', resolve);
                    })
            )
        );
    });
}

for (const { screens, ...size } of PHONES)
    test(`em ${size.width}px, o que já se pode tocar não sai do lugar quando os dados demoram`, async ({
        page
    }) => {
        test.setTimeout(300_000);
        await page.setViewportSize(size);
        await login(page);
        await page.addInitScript(() => {
            const places = new Map<Element, number>();
            const moved: string[] = [];
            Object.assign(window, { moved });
            const look = () => {
                const seen = new Set<Element>();
                for (const item of document.querySelectorAll<HTMLElement>(
                    'main :is(button, a, input, select, summary, textarea)'
                )) {
                    const box = item.getBoundingClientRect();
                    if (!box.width || box.top > innerHeight || !item.checkVisibility()) continue;
                    seen.add(item);
                    const top = box.top + scrollY;
                    const before = places.get(item);
                    if (before !== undefined && Math.abs(before - top) > 10) {
                        const name = item.innerText || item.ariaLabel || item.tagName;
                        moved.push(
                            `"${name.slice(0, 30)}" ${Math.round(before)} → ${Math.round(top)}`
                        );
                    }
                    places.set(item, top);
                }
                for (const item of places.keys()) if (!seen.has(item)) places.delete(item);
                requestAnimationFrame(look);
            };
            // a troca da fonte do sistema pela do app, na primeira visita, ainda pode mudar uma linha
            document.addEventListener('DOMContentLoaded', () => {
                void document.fonts
                    .load("1em 'DM Sans Variable'")
                    .then(() => requestAnimationFrame(look));
            });
        });
        // cada resposta com um atraso próprio: uma chega depois da outra, como no SIGAA
        await page.route('**/api/**', async (route) => {
            const { pathname } = new URL(route.request().url());
            await new Promise((resolve) => {
                setTimeout(resolve, 300 + (pathname.length % 7) * 150);
            });
            if (!pathname.endsWith('/curriculum')) {
                await route.continue().catch(() => {});
                return;
            }
            // curso de verdade quase sempre tem mais de uma matriz, com código mais curto que o sintético
            const response = await route.fetch();
            const { alternatives: _, ...matrix } = await response.json();
            const alternatives = [{ ...matrix, sigaa_id: 999, code: 'OUTRA/1' }];
            await route
                .fulfill({ response, json: { ...matrix, code: '60810/-2', alternatives } })
                .catch(() => {});
        });
        const jumps: Record<string, string[]> = {};
        // em sequência de propósito: todas usam a mesma sessão
        // oxlint-disable no-await-in-loop
        for (const path of screens) {
            await forget(page);
            await page.goto(path);
            await ready(page);
            await page.waitForLoadState('networkidle');
            const moved = await page.evaluate(() =>
                'moved' in window && Array.isArray(window.moved) ? window.moved.map(String) : []
            );
            if (moved.length > 0) jumps[path] = moved.slice(0, 5);
        }
        // oxlint-enable no-await-in-loop
        expect(jumps).toEqual({});
    });
