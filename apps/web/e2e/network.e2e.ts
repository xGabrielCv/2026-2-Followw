import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

import { resetAdmin, setupOwner } from './helpers/admin';
import { onPageError } from './helpers/engine';
import { login, ready } from './helpers/student';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('proteções de rede e de dados pessoais são ligadas pelo painel', async ({ browser }) => {
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    const failures: string[] = [];
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);

    await admin.goto('/api/admin#network');
    await admin.getByRole('button', { name: 'Rede', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Proteções' })).toBeVisible();
    await expect(admin.locator('#main')).toContainText('nunca é bloqueado');
    const brazil = admin.getByRole('switch', { name: 'Só aceitar endereços do Brasil' });
    await expect(brazil).toBeDisabled();
    const trap = admin.getByRole('switch', { name: 'Armadilhas contra invasores' });
    await trap.check();
    await admin.getByRole('textbox', { name: 'Endereços bloqueados' }).fill('8.8.8.0/24');
    await admin.getByRole('button', { name: 'Salvar regras de rede' }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Confirmar' }).click();
    await expect(admin.locator('#notice')).toContainText('Regras de rede salvas');
    await expect(trap).toBeChecked();
    await expect(
        admin.getByRole('spinbutton', { name: 'Duração do bloqueio (horas)' })
    ).toHaveValue('24');
    await admin.getByRole('textbox', { name: 'Endereço para testar' }).fill('8.8.8.8');
    await admin.getByRole('button', { name: 'Testar', exact: true }).click();
    await expect(admin.locator('#main')).toContainText('Seria barrado');
    await admin.screenshot({ path: `${artifacts}/admin-network.png`, fullPage: true });

    await admin.getByRole('button', { name: /^Aprovação de envios/ }).click();
    const filter = admin.getByRole('switch', { name: 'Bloquear publicações com dados pessoais' });
    await expect(filter).toBeChecked();
    await filter.uncheck();
    await expect(admin.getByRole('switch', { name: 'CPF', exact: true })).toBeDisabled();
    await filter.check();
    await admin.getByRole('switch', { name: 'Telefone fixo' }).check();
    await admin.getByRole('button', { name: 'Salvar regras' }).click();
    await expect(admin.locator('#notice')).toContainText('Regras de aprovação salvas');
    await expect(admin.getByRole('switch', { name: 'Telefone fixo' })).toBeChecked();
    await admin.screenshot({ path: `${artifacts}/admin-personal-data.png`, fullPage: true });

    await admin.getByRole('button', { name: 'Rede', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Proteções' })).toBeVisible();
    await admin.setViewportSize({ width: 320, height: 700 });
    await expect(admin.getByRole('heading', { name: 'Proteções' })).toBeVisible();
    const overflow = await admin.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await admin.screenshot({ path: `${artifacts}/admin-network-320.png`, fullPage: true });
    expect(failures).toEqual([]);
});

test('envio com dado pessoal abre o aviso e o chamado leva o vínculo ao painel', async ({
    browser
}) => {
    const failures: string[] = [];
    resetAdmin();
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);

    const student = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(student, (message) => failures.push(message));
    await login(student);
    await student.goto('/guias/novo');
    await ready(student);
    await student.getByLabel('Título', { exact: true }).fill('Guia');
    await expect(student.getByText('Mínimo de 5 caracteres. Falta 1.')).toBeVisible();
    await student.getByLabel('Título', { exact: true }).fill('Guia de teste');
    await student.getByLabel('Resumo', { exact: true }).fill('Resumo com mais de dez letras');
    await student
        .getByRole('textbox', { name: 'Passo a passo' })
        .fill('Meu CPF é 123.456.789-09 e este texto passa dos cinquenta caracteres.');
    await student.getByRole('button', { name: /Enviar para aprovação/ }).click();
    const warning = student.getByRole('dialog', { name: 'Dado pessoal identificado' });
    await expect(warning.getByRole('list', { name: 'O que foi identificado' })).toContainText(
        'CPF'
    );
    await student.screenshot({ path: `${artifacts}/student-blocked.png` });
    await warning.getByRole('button', { name: 'Abrir um chamado' }).click();
    const ticket = student.getByRole('dialog', { name: 'Novo chamado' });
    await expect(ticket).toContainText('vínculo automático');
    await ticket.screenshot({ path: `${artifacts}/student-ticket.png` });
    await ticket.getByRole('button', { name: 'Enviar' }).click();
    await expect(student.getByRole('dialog', { name: /Chamado #\d+ aberto/ })).toBeVisible();

    await admin.goto('/api/admin');
    await admin.getByRole('button', { name: /^Chamados de suporte/ }).click();
    await admin.locator('tr.clickable').first().click();
    await expect(admin.getByRole('heading', { name: 'Envio barrado vinculado' })).toBeVisible();
    await admin.screenshot({ path: `${artifacts}/admin-blocked-ticket.png` });
    await admin.getByRole('button', { name: 'Parar de bloquear' }).first().click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Confirmar' }).click();
    await expect(admin.locator('#notice')).toContainText('Grafia liberada');
    expect(failures).toEqual([]);
});
