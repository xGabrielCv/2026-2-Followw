import { login, ready } from './helpers/student';
import { expect, test, type Locator } from './helpers/test';

/** Dois toques no mesmo ponto, com o intervalo de quem clica duas vezes por hábito. */
async function tapTwice(button: Locator) {
    const page = button.page();
    await button.click();
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.mouse.up();
    // tempo para a janela fechar, se o segundo toque a tiver acertado
    await page.waitForTimeout(600);
}

test('tocar duas vezes não fecha a janela que o primeiro toque abriu', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page);
    await page.goto('/achados-e-perdidos');
    await ready(page);
    await tapTwice(page.getByRole('button', { name: 'Perdi um objeto' }));
    const notice = page.getByRole('dialog');
    await expect(notice).toBeVisible();
    // passado o instante do toque duplo, tocar fora volta a fechar
    await page.mouse.click(8, 450);
    await expect(notice).toBeHidden();

    await page.goto('/guias/novo');
    await ready(page);
    await page.getByLabel('Título', { exact: true }).fill('Guia de teste');
    await page.getByLabel('Resumo', { exact: true }).fill('Resumo com mais de dez letras');
    await page
        .getByRole('textbox', { name: 'Passo a passo' })
        .fill('Meu CPF é 123.456.789-09 e este texto passa dos cinquenta caracteres.');
    await tapTwice(page.getByRole('button', { name: /Enviar para aprovação/ }));
    await expect(page.getByRole('dialog', { name: 'Dado pessoal identificado' })).toBeVisible();
});
