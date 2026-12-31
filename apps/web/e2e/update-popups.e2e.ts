import { fileURLToPath } from 'node:url';

import { resetAdmin, setupOwner } from './helpers/admin';
import { onPageError } from './helpers/engine';
import { login, stored } from './helpers/student';
import { expect, test } from './helpers/test';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('aviso de atualização em modo de teste aparece, leva à tela e pode ser silenciado', async ({
    browser
}) => {
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);
    await admin.goto('/api/admin');
    await admin.getByRole('button', { name: /^Avisos de atualização/ }).click();
    await expect(
        admin.getByRole('heading', { name: 'Avisos de atualização', exact: true })
    ).toBeVisible();
    const rule = admin.locator('details', { hasText: 'Grupo novo na turma' });
    await admin.screenshot({ path: `${artifacts}/admin-avisos.png`, fullPage: true });
    await rule.locator('summary').click();
    await rule.getByLabel('Modo de teste').check();
    // o sorteio dos lembretes não pode atrapalhar este passo
    const shareOff = admin.locator('details', {
        hasText: 'Lembrete de compartilhar índices das turmas'
    });
    await shareOff.locator('summary').click();
    await shareOff.getByLabel('Ativar este aviso').uncheck();
    const saved = admin.waitForResponse(
        (response) =>
            response.url().endsWith('/update-popups') && response.request().method() === 'PUT'
    );
    await admin.getByRole('button', { name: 'Salvar configuração' }).click();
    expect((await saved).ok()).toBe(true);

    const student = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(student, (message) => failures.push(message));
    await login(student);
    const popup = student.getByRole('dialog', { name: 'Novo grupo de turma' });
    await expect(popup).toBeVisible({ timeout: 20000 });
    await expect(popup).toContainText('teste');
    await student.screenshot({ path: `${artifacts}/update-popup-mobile.png` });

    await popup.getByRole('button', { name: 'Não mostrar novamente' }).click();
    const ask = student.getByRole('dialog', { name: 'Não mostrar este aviso de novo?' });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Nunca mais deste tipo' }).click();
    await expect(student.getByRole('dialog')).toHaveCount(0);

    await popup.waitFor({ state: 'detached' });

    // lembrete de compartilhar índices: seletor liga e desliga, e quem já compartilha não o vê mais
    const groupRule = admin.locator('details', { hasText: 'Grupo novo na turma' });
    await groupRule.evaluate((node: HTMLDetailsElement) => (node.open = true));
    await groupRule.getByLabel('Modo de teste').uncheck();
    const shareRule = admin.locator('details', {
        hasText: 'Lembrete de compartilhar índices das turmas'
    });
    await shareRule.evaluate((node: HTMLDetailsElement) => (node.open = true));
    await shareRule.getByLabel('Ativar este aviso').check();
    await shareRule.getByLabel('Modo de teste').check();
    const savedShare = admin.waitForResponse(
        (response) =>
            response.url().endsWith('/update-popups') && response.request().method() === 'PUT'
    );
    await admin.getByRole('button', { name: 'Salvar configuração' }).click();
    expect((await savedShare).ok()).toBe(true);
    const sharer = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(sharer, (message) => failures.push(message));
    await login(sharer, '251000000', { reminders: true });
    const share = sharer.getByRole('dialog', { name: 'Compartilhar índices das minhas turmas' });
    await expect(share).toBeVisible({ timeout: 20000 });
    await sharer.screenshot({ path: `${artifacts}/share-reminder-mobile.png` });
    const toggle = share.getByRole('switch');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await share.getByRole('button', { name: 'Continuar' }).click();
    await stored(sharer);
    await sharer.reload();
    await expect(
        sharer.getByRole('dialog', { name: 'Compartilhar índices das minhas turmas' })
    ).toHaveCount(0, { timeout: 15000 });

    // busca do painel: encontra uma opção pelo nome e abre a página dela
    await admin.getByRole('button', { name: /^Buscar no painel/ }).click();
    await admin.getByLabel('Palavras a buscar').fill('lembrete backup');
    const hit = admin.locator('.search-hit', { hasText: 'Lembrete de fazer backup' });
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(
        admin.getByRole('heading', { name: 'Avisos de atualização', exact: true })
    ).toBeVisible();
    expect(failures).toEqual([]);
});
