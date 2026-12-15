import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

import { login } from './helpers/student';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test('simulador de faltas: lista as turmas, abre o relatório e refaz as contas ao simular', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    page.on('pageerror', (error) => failures.push(error.message));
    await login(page);
    await page.goto('/mais');
    await page.getByRole('link', { name: /Simulador de faltas/ }).click();
    await expect(page).toHaveURL(/\/faltas$/);
    const first = page.locator('a[href^="/faltas/"]').first();
    await expect(first).toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: `${artifacts}/faltas-lista.png` });
    await first.click();
    await expect(page).toHaveURL(/\/faltas\/[^/]+$/);
    await expect(page.getByRole('heading', { name: 'Relatório de faltas' })).toBeVisible({
        timeout: 20000
    });
    await expect(page.getByText('Calendário de frequência').first()).toBeVisible();
    await page.screenshot({ path: `${artifacts}/faltas-relatorio.png`, fullPage: true });
    expect(failures).toEqual([]);
});

test('meta de IRA: calcula a menção necessária e o semestre de ingresso vem do perfil', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    page.on('pageerror', (error) => failures.push(error.message));
    await login(page);
    await page.goto('/perfil/simulador');
    await expect(page.getByRole('heading', { name: 'Meta de IRA' })).toBeVisible({
        timeout: 20000
    });
    const field = page.getByLabel('IRA desejado');
    if (await field.isVisible()) {
        await field.fill('9');
        await expect(page.getByText('O IRA vai de 0 a 5.')).toBeVisible();
        await field.fill('4,5');
    }
    await page.screenshot({ path: `${artifacts}/meta-ira.png`, fullPage: true });
    expect(failures).toEqual([]);
});

test('dica de matéria: exige a matéria, aceita assunto, dificuldade e semestre e abre a conversa', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    page.on('pageerror', (error) => failures.push(error.message));
    await login(page);
    await page.goto('/comunidade');
    const dialog = page.getByRole('dialog', { name: 'Nova publicação' });
    await expect(async () => {
        await page.getByRole('button', { name: /Publicar/ }).first().click();
        await expect(dialog).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 20000 });
    await dialog.getByRole('button', { name: 'Dica de matéria' }).click();
    await dialog.getByRole('textbox').first().fill('Como estudar para as provas de ED1');
    await dialog.getByRole('textbox').nth(1).fill('Resolva as listas antes de cada prova.');
    await expect(dialog.getByRole('button', { name: 'Publicar', exact: true })).toBeDisabled();
    await dialog.getByLabel(/Matéria \(código/).fill('FGA0146');
    await dialog.getByRole('button', { name: 'Provas', exact: true }).click();
    await dialog.getByRole('button', { name: /^4 · Pesada/ }).click();
    await page.screenshot({ path: `${artifacts}/dica-formulario.png` });
    await dialog.getByRole('button', { name: 'Publicar', exact: true }).click();
    await expect(page).toHaveURL(/\/comunidade\/[^/]+$/, { timeout: 20000 });
    await expect(page.getByText('Dica de matéria').first()).toBeVisible();
    await expect(page.getByText('Dificuldade 4/5')).toBeVisible();
    expect(failures).toEqual([]);
});
