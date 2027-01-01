import { type Page, test as base } from '@playwright/test';

export * from '@playwright/test';

/** O último toque que o aparelho ainda está guardando: a gravação é cifrada e leva alguns ms. */
const stored = (page: Page) =>
    page
        .evaluate(async () => {
            await navigator.locks?.request('followw:encrypted-vault', () => {});
        })
        // página em branco, fechada ou já de saída: não há o que esperar
        .catch(() => {});

/**
 * Trocar de endereço ou recarregar espera a gravação. O teste sai da página milissegundos depois
 * do toque, coisa que ninguém consegue, e cortava a gravação no meio quando a máquina estava ocupada.
 */
const patient = new WeakSet<object>();
function waitBeforeLeaving(page: Page) {
    const all: Page = Object.getPrototypeOf(page);
    if (patient.has(all)) return;
    patient.add(all);
    // oxlint-disable-next-line typescript/unbound-method -- chamados logo abaixo com a própria página
    const { goto, reload } = all;
    all.goto = async function (this: Page, ...options) {
        await stored(this);
        return goto.apply(this, options);
    };
    all.reload = async function (this: Page, ...options) {
        await stored(this);
        return reload.apply(this, options);
    };
}

/**
 * O `test` de toda jornada: fecha no fim as janelas que ela abriu por conta própria. Elas ficavam
 * abertas no mesmo navegador até o fim da suíte, e com várias o WebKit para de entregar os cliques.
 */
export const test = base.extend<{ closeWindows: void }>({
    closeWindows: [
        async ({ browser, page }, use) => {
            waitBeforeLeaving(page);
            await use();
            // uma resposta que o teste ainda atrasava não pode estourar no teste seguinte
            const pages = browser.contexts().flatMap((context) => context.pages());
            await Promise.all(pages.map((open) => open.unrouteAll({ behavior: 'ignoreErrors' })));
            await Promise.all(browser.contexts().map((context) => context.close()));
        },
        { auto: true }
    ]
});
