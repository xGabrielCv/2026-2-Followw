import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

import { resetAdmin, setupOwner } from './helpers/admin';
import { login, ready } from './helpers/student';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('"O que há de novo" é configurado pelo painel e aparece ao abrir o site', async ({
    browser
}) => {
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    admin.on('pageerror', (error) => failures.push(error.message));
    await setupOwner(admin);

    await admin.goto('/api/admin');
    await admin.getByRole('button', { name: /^Novidades/ }).click();
    await expect(admin.getByRole('heading', { name: 'Novidades', exact: true })).toBeVisible();
    await admin.getByRole('button', { name: 'Carregar texto de teste' }).click();
    await admin.getByLabel('Exibição do aviso').selectOption('normal');
    await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(admin.locator('#notice')).toContainText('Aviso salvo');

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const visitor = await context.newPage();
    visitor.on('pageerror', (error) => failures.push(error.message));
    await visitor.goto('/');
    await ready(visitor);
    const dialog = visitor.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('v0.0.1-teste');
    await visitor.screenshot({ path: `${artifacts}/whats-new-mobile.png` });

    await dialog.getByRole('button', { name: 'Continuar' }).click();
    await expect(dialog).toBeHidden();
    await visitor.reload();
    await ready(visitor);
    await expect(visitor.getByRole('dialog')).toBeVisible();

    await visitor
        .getByRole('dialog')
        .getByRole('button', { name: 'Não mostrar novamente' })
        .click();
    await visitor.reload();
    await ready(visitor);
    await expect(visitor.getByRole('dialog')).toBeHidden();

    await login(visitor);
    await visitor.getByRole('button', { name: /O que há de novo/ }).click();
    await expect(visitor.getByRole('dialog')).toContainText('v0.0.1-teste');
    await visitor.getByRole('dialog').getByRole('button', { name: 'Continuar' }).click();

    await admin.getByLabel('Exibição do aviso').selectOption('forced');
    const saved = admin.waitForResponse(
        (response) => response.url().endsWith('/whats-new') && response.request().method() === 'PUT'
    );
    await admin.getByRole('button', { name: 'Salvar', exact: true }).click();
    expect((await saved).ok()).toBe(true);
    // aparelho novo: o app guarda a configuração por até 1 minuto, então a mudança chega em quem abre agora
    const other = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    other.on('pageerror', (error) => failures.push(error.message));
    await other.goto('/');
    await ready(other);
    const forced = other.getByRole('dialog');
    await expect(forced).toBeVisible();
    await expect(forced.getByRole('button', { name: 'Não mostrar novamente' })).toHaveCount(0);

    await admin.getByRole('button', { name: 'Excluir este texto' }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Excluir' }).click();
    await expect(admin.locator('#notice')).toContainText('Texto excluído');
    expect(failures).toEqual([]);
});
