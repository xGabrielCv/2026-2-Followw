import { onPageError } from './helpers/engine';
import { login } from './helpers/student';
import { expect, test } from './helpers/test';

for (const { group, button, title, content } of [
    {
        group: 'Documentos acadêmicos',
        button: 'Abrir atestado de matrícula',
        title: 'Atestado de matrícula',
        content: 'ESTRUTURAS DE DADOS 1'
    },
    {
        group: 'Meu curso',
        button: 'Abrir minhas notas',
        title: 'Minhas notas',
        content: 'ORIENTAÇÃO A OBJETOS'
    }
])
    test(`${title.toLowerCase()} abre na tela, cabe no celular e some ao fechar`, async ({
        page
    }) => {
        const failures: string[] = [];
        onPageError(page, (message) => failures.push(message));
        await page.setViewportSize({ width: 390, height: 844 });
        await login(page);
        await page.getByRole('button', { name: group }).click();
        await page.getByRole('button', { name: button }).click();
        const dialog = page.getByRole('dialog', { name: title });
        const sheet = dialog.frameLocator('iframe');
        await expect(sheet.getByText(content)).toBeVisible();
        await expect(sheet.getByText('Matrícula: 251000000')).toBeVisible();
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: /Imprimir/ })).toBeEnabled();
        const box = await dialog.locator('iframe').boundingBox();
        expect(box!.width).toBeGreaterThan(200);
        expect(box!.width).toBeLessThanOrEqual(390);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(page.locator('iframe')).toHaveCount(0);
        // a janela do grupo continua aberta por baixo
        await expect(page.getByRole('dialog', { name: group })).toBeVisible();
        expect(failures).toEqual([]);
    });

test('histórico e carteirinha chegam como arquivo, com o nome certo', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Documentos acadêmicos' }).click();
    for (const [button, name] of [
        ['Baixar carteirinha estudantil', 'carteirinha.pdf'],
        ['Baixar histórico acadêmico', 'historico.pdf']
    ]) {
        // oxlint-disable-next-line no-await-in-loop -- o app baixa um documento por vez
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('button', { name: button }).click()
        ]);
        expect(download.suggestedFilename()).toBe(name);
    }
});
