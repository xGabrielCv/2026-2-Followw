/* oxlint-disable no-await-in-loop -- os eventos de um gesto precisam chegar em sequência */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { canSwipe, isMobile } from './helpers/engine';
import { login, ready } from './helpers/student';

test.use({ isMobile, hasTouch: true, viewport: { width: 320, height: 280 } });

test.beforeEach(({ page }) => {
    page.setDefaultTimeout(7000);
});
async function verificarRolagem(page: Page, painel?: Locator) {
    const area = painel ?? page.locator('html');
    await expect(area).toBeVisible();
    if (painel) {
        await expect
            .poll(() =>
                area.evaluate((element) => {
                    const rect = element.getBoundingClientRect();
                    const top = visualViewport?.offsetTop ?? 0;
                    return (
                        rect.top >= top - 1 &&
                        rect.bottom <= top + (visualViewport?.height ?? innerHeight) + 1
                    );
                })
            )
            .toBe(true);
    }
    const fundo = await page.evaluate(() => window.scrollY);
    const { x, y, distancia } = await area.evaluate(async (element) => {
        const popup = element.closest('[data-slot="drawer-popup"]') ?? element;
        await Promise.all(popup.getAnimations().map((animation) => animation.finished));
        element.scrollTop = 0;
        await new Promise(requestAnimationFrame);
        const rect = element.getBoundingClientRect();
        const topo = Math.max(rect.top, visualViewport?.offsetTop ?? 0);
        const altura = Math.min(element.clientHeight, visualViewport?.height ?? innerHeight);
        return { x: rect.left + 10, y: topo + altura * 0.7, distancia: altura * 0.5 };
    });
    if (canSwipe(page)) {
        // Um evento sintético do DOM não aciona a rolagem nativa do Chromium.
        const session = await page.context().newCDPSession(page);
        await session.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x, y }]
        });
        for (let i = 1; i <= 8; i++) {
            await session.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x, y: y - (distancia * i) / 8 }]
            });
        }
        // Solta o dedo depois de parar o movimento, para não disparar a inércia do Chromium.
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await session.detach();
    } else await area.evaluate((element, passo) => element.scrollBy(0, passo), distancia);
    await expect.poll(() => area.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    await area.evaluate(async (element) => {
        let previous = -1;
        let frames = 0;
        while (frames < 4) {
            await new Promise(requestAnimationFrame);
            if (element.scrollTop === previous) frames++;
            else frames = 0;
            previous = element.scrollTop;
        }
    });
    const controles = (painel ?? page.locator('main')).locator(
        ':is(a[href], button, input, select, textarea, [role="button"], [role="combobox"]):visible'
    );
    const total = await controles.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
        const controle = controles.nth(i);
        await expect
            .poll(() =>
                controle.evaluate((el) => {
                    el.scrollIntoView({ block: 'center', behavior: 'instant' });
                    const rect = el.getBoundingClientRect();
                    const top = visualViewport?.offsetTop ?? 0;
                    const bottom = top + (visualViewport?.height ?? innerHeight);
                    const alvo = document.elementFromPoint(
                        rect.x + rect.width / 2,
                        rect.y + rect.height / 2
                    );
                    if (rect.top >= top - 1 && rect.bottom <= bottom + 1 && el.contains(alvo))
                        return null;
                    return el.getAttribute('aria-label') || el.textContent || el.id || el.tagName;
                })
            )
            .toBeNull();
    }
    if (painel) expect(await page.evaluate(() => window.scrollY)).toBe(fundo);
}

async function abrirTeclado(campo: Locator) {
    await campo.evaluate((el) => {
        el.scrollIntoView({ block: 'end' });
        // O teclado reduz apenas a área visível, sem mudar a altura do documento.
        Object.defineProperties(window.visualViewport, {
            height: { value: 172 },
            offsetTop: { value: 24 }
        });
        window.visualViewport?.dispatchEvent(new Event('resize'));
    });
    await expect(campo).toBeFocused();
    await expect
        .poll(() =>
            campo.evaluate((el) => {
                const rect = el.getBoundingClientRect();
                return rect.top >= 24 && rect.bottom <= 196;
            })
        )
        .toBe(true);
}

test('login permite rolar até os links abaixo do formulário em paisagem', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 260 });
    await page.goto('/login');
    await ready(page);
    await verificarRolagem(page);
    const senha = page.getByLabel('Senha do SIGAA', { exact: true });
    await senha.focus();
    await abrirTeclado(senha);
    await verificarRolagem(page);
});

test('chamado mantém o campo focado e as ações acessíveis com teclado', async ({ page }) => {
    await page.goto('/suporte');
    await ready(page);
    await verificarRolagem(page);
    const novo = page.getByRole('button', { name: 'Novo chamado' });
    await novo.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    const dialog = page.getByRole('dialog', { name: 'Novo chamado' });
    await dialog.getByLabel('Título').fill('Dúvida sobre o aplicativo');
    const mensagem = dialog.getByLabel('Mensagem');
    await mensagem.fill('Como usar o calendário?');
    await abrirTeclado(mensagem);
    await expect(dialog.getByRole('button', { name: 'Enviar' })).toBeEnabled();
    await verificarRolagem(page, dialog);
    await dialog.getByRole('button', { name: 'Voltar' }).tap();
    await expect(dialog).toBeHidden();
});

test('armazenamento permite alcançar todos os controles em tela muito baixa', async ({ page }) => {
    await page.goto('/perfil/dados');
    await ready(page);
    await page.getByRole('button', { name: /Configurar armazenamento/ }).tap();
    const dialog = page.getByRole('dialog', { name: 'Configurar armazenamento' });
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 320, height: 180 });
    await verificarRolagem(page, dialog);
    await dialog.getByRole('button', { name: /^Apagar turmas, calendário/ }).tap();
    await dialog.getByRole('button', { name: 'Cancelar' }).tap();
});

test('confirmação e folha do RU rolam sem mover a página de fundo', async ({ page }) => {
    await page.route('**/api/me/ru-token', (route) =>
        route.fulfill({ json: { token: 'teste', valid_until: '2099-01-01' } })
    );
    await login(page);
    await page.goto('/perfil/dados');
    await ready(page);
    await page.getByRole('button', { name: /Apagar os dados deste aparelho/ }).tap();
    const alerta = page.getByRole('alertdialog', { name: 'Apagar os dados deste aparelho?' });
    await expect(alerta).toBeVisible();
    await page.setViewportSize({ width: 320, height: 200 });
    await verificarRolagem(page, alerta);
    await alerta.getByRole('button', { name: 'Cancelar' }).tap();
    await page.goto('/ru');
    await ready(page);
    await page.getByRole('button', { name: 'Ver QR code da carteirinha' }).tap();
    const folha = page.locator('[data-slot="drawer-content"]');
    await expect(folha.getByText(/Apresente este QR code/)).toBeVisible();
    await verificarRolagem(page, folha);
    await folha.getByRole('button', { name: 'Fechar' }).tap();
    await expect(folha).toBeHidden();
});
