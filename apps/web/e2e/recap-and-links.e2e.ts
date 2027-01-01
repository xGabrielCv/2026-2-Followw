import { resetAdmin, setupOwner } from './helpers/admin';
import { ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.beforeEach(async ({ page }) => {
    resetAdmin();
    await setupOwner(page);
});
test.afterEach(resetAdmin);

test('painel mostra a prévia do recap e o player abre com dados de exemplo', async ({ page }) => {
    await page.goto('/api/admin#recap');
    await expect(page.getByRole('heading', { name: 'Recap mensal', exact: true })).toBeVisible();
    const preview = page.getByLabel('Quantidade de janelas na prévia');
    await preview.selectOption('24');
    await expect(preview).toHaveValue('24');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/recap?exemplo=1');
    await expect(page.getByRole('feed')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
    );
});

test('login escolhe o vínculo sintético e troca no Perfil', async ({ page }) => {
    await page.addInitScript(() => {
        sessionStorage.setItem('followw:share-prompt-session', '1');
        const muted = Object.fromEntries(
            ['review', 'group', 'material', 'backup', 'share'].map((kind) => [
                `remind_${kind}`,
                true
            ])
        );
        localStorage.setItem('followw:update-popups', JSON.stringify({ seen: {}, muted }));
    });
    const headers = { 'X-Admin-Request': '1' };
    const flags = await Promise.all(
        ['multiple_links', 'test_account'].map((flag) =>
            page.request.put(`/api/admin/api/flags/${flag}`, { headers, data: { enabled: true } })
        )
    );
    expect(flags.every((response) => response.ok())).toBe(true);
    await page.goto('/login');
    await ready(page);
    await page.getByRole('textbox', { name: 'Matrícula', exact: true }).fill('000000000');
    await page.getByLabel('Senha do SIGAA', { exact: true }).fill('teste123');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Escolha o seu vínculo' });
    await chooser.getByRole('button', { name: /000000001/ }).click();
    await expect(page).toHaveURL(/\/perfil$/);
    expect((await (await page.request.get('/api/me')).json()).registration).toBe('000000001');
    expect(await (await page.request.get('/api/auth/sigaa/link')).json()).toEqual({
        switchable: true
    });
    await page.getByRole('button', { name: 'Meu curso' }).click({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Trocar de vínculo' }).click({ timeout: 15_000 });
    await chooser.getByRole('button', { name: /000000002/ }).click();
    await expect
        .poll(async () => (await (await page.request.get('/api/me')).json()).registration)
        .toBe('000000002');
});
