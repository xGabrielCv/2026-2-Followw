import { test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * O `test` de toda jornada: fecha no fim as janelas que ela abriu por conta própria. Elas ficavam
 * abertas no mesmo navegador até o fim da suíte, e com várias o WebKit para de entregar os cliques.
 */
export const test = base.extend<{ closeWindows: void }>({
    closeWindows: [
        async ({ browser }, use) => {
            await use();
            await Promise.all(browser.contexts().map((context) => context.close()));
        },
        { auto: true }
    ]
});
