import type { Page } from '@playwright/test';

const engineOf = (page: Page) => page.context().browser()?.browserType().name();

/** O Firefox do Playwright não simula a página de celular; a largura e o toque, sim. */
export const isMobile = process.env.FOLLOWW_E2E_BROWSER !== 'firefox';

/** Só o Chromium aceita o arrasto de dedo simulado; nos outros a jornada usa o caminho sem gesto. */
export const canSwipe = (page: Page) => engineOf(page) === 'chromium';

/**
 * O WebKit do Playwright para Windows manda cookies mesmo com `credentials: 'omit'`, até num
 * servidor vazio; o do Safari não. A separação entre sessão e publicação é conferida no Chromium.
 */
export const omitsCookies = (page: Page) => engineOf(page) !== 'webkit';

/** Avisos do próprio navegador, que não são defeito da tela. */
const ENGINE_NOISE = [
    // trocar de tela cancela um pedido que ainda estava a caminho, mesmo na própria origem
    /due to access control checks/,
    // cada `<select>` nativo é desenhado com um estilo interno que a política da página acusa
    /Refused to apply a stylesheet/
];

export const isEngineNoise = (message: string) =>
    ENGINE_NOISE.some((pattern) => pattern.test(message));

export function onPageError(page: Page, report: (message: string) => void) {
    page.on('pageerror', (error) => {
        if (!isEngineNoise(error.message)) report(error.message);
    });
}
