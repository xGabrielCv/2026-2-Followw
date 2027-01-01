import type { Page } from '@playwright/test';

import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

const VAULT = 'followw:encrypted-vault';
const classroom = (page: Page) =>
    page.getByRole('heading', { name: 'ESTRUTURAS DE DADOS 1', exact: true });

/** Uma página da mesma origem sem o app, para mexer no armazenamento sem ninguém segurando o banco. */
const outside = (page: Page) => page.goto('/robots.txt');

async function publish(page: Page, title: string) {
    await page.goto('/comunidade');
    await ready(page);
    await page
        .getByRole('button', { name: /Nova publicação|Publicar/ })
        .first()
        .click();
    const dialog = page.getByRole('dialog', { name: 'Nova publicação' });
    await dialog.getByRole('textbox').first().fill(title);
    await dialog.getByRole('textbox').nth(1).fill('Texto sintético para conferir a chave.');
    await dialog.getByRole('button', { name: 'Publicar', exact: true }).click();
    return dialog;
}

test('navegador que perdeu só a chave do aparelho: avisa, lê e publica', async ({ page }) => {
    await login(page);
    // a chave desta publicação é o que se perde: com o cofre vazio não haveria o que avisar
    await expect(await publish(page, 'Publicação com a chave antiga')).toHaveCount(0);
    await expect(page.getByText('Publicação com a chave antiga')).toBeVisible();

    // com pouco espaço, o navegador apaga o IndexedDB e deixa o localStorage
    await outside(page);
    await page.evaluate(
        () =>
            new Promise<void>((resolve, reject) => {
                const request = indexedDB.deleteDatabase('keyval-store');
                request.addEventListener('success', () => resolve());
                request.addEventListener('error', () => reject(new Error('não apagou')));
                request.addEventListener('blocked', () => reject(new Error('banco em uso')));
            })
    );
    await page.goto('/turmas');
    await ready(page);
    await expect(classroom(page)).toBeVisible();
    const notice = page.getByRole('alert').filter({ hasText: 'apagou a chave' });
    // a dispensa do lembrete de avaliar também se perdeu: ele volta a abrir por cima da página
    await expect(async () => {
        const close = page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true });
        if (await close.isVisible()) await close.click({ timeout: 1000 });
        await expect(notice).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15000 });
    await notice.getByRole('button', { name: 'Entendi' }).click();
    await expect(notice).toHaveCount(0);

    const dialog = await publish(page, 'Publicação com a chave nova');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Publicação com a chave nova')).toBeVisible();
    await page.reload();
    await ready(page);
    await expect(page.getByText('Publicação com a chave nova')).toBeVisible();
    await expect(notice).toHaveCount(0);
});

test('cofre que não abre: o app continua lendo e oferece recomeçar', async ({ page }) => {
    await login(page);
    await outside(page);
    await page.evaluate((key) => localStorage.setItem(key, 'v1.invalido.adulterado'), VAULT);
    await page.goto('/turmas');
    await ready(page);
    await expect(classroom(page)).toBeVisible();

    // sem onde guardar a chave, publicar perderia a edição e a exclusão para sempre
    const dialog = await publish(page, 'Publicação sem chave guardada');
    await expect(dialog).toContainText('Nada foi enviado');
    await page.keyboard.press('Escape');
    await page
        .getByRole('alert')
        .getByRole('button', { name: 'Recomeçar neste navegador' })
        .click();
    await expect(page.getByText('não abre mais')).toHaveCount(0);

    await expect(await publish(page, 'Publicação depois de recomeçar')).toHaveCount(0);
    await expect(page.getByText('Publicação depois de recomeçar')).toBeVisible();
    await expect(page.getByText('Publicação sem chave guardada')).toHaveCount(0);
});
