import { fileURLToPath } from 'node:url';

import { resetAdmin, setupOwner } from './helpers/admin';
import { isEngineNoise, onPageError } from './helpers/engine';
import { login, ready, syntheticPdf } from './helpers/student';
import { expect, test } from './helpers/test';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('envio retido avisa o aluno e só aparece depois de aprovado no painel', async ({
    browser
}) => {
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1440, height: 900 } })
    ).newPage();
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);
    await admin.goto('/api/admin#approvals');
    await admin.getByRole('button', { name: /^Aprovação de envios/ }).click();
    await expect(admin.getByRole('heading', { name: 'Fila de análise' })).toBeVisible();
    await expect(admin.getByText('Nada esperando análise.')).toBeVisible();
    await admin.getByRole('switch', { name: 'Dúvidas e posts' }).check();
    await admin.getByRole('spinbutton', { name: 'Tempo médio de análise' }).fill('3');
    await expect(admin.locator('#main')).toContainText('cerca de 3 dias');
    await admin.getByRole('button', { name: 'Salvar regras' }).click();
    await expect(admin.locator('#notice')).toContainText('Regras de aprovação salvas');

    const student = await (await browser.newContext()).newPage();
    onPageError(student, (message) => failures.push(message));
    await login(student);
    await student.goto('/comunidade');
    await ready(student);
    const title = 'Pergunta que passa pela moderação';
    await student
        .getByRole('button', { name: /Nova publicação|Publicar|Perguntar/ })
        .first()
        .click();
    const dialog = student.getByRole('dialog', { name: 'Nova publicação' });
    await dialog.getByRole('textbox').first().fill(title);
    await dialog.getByRole('textbox').nth(1).fill('Texto sintético para a fila.');
    await dialog.getByRole('button', { name: 'Publicar', exact: true }).click();
    const held = student.getByRole('dialog', { name: 'Enviado para análise' });
    await expect(held).toContainText('cerca de 3 dias');
    await expect(held).toContainText('Nenhum nome');
    // nada foi publicado ainda, e a tela não pode dizer que foi
    await expect(student.getByText('Publicado na Comunidade')).toHaveCount(0);
    await student.screenshot({ path: `${artifacts}/held-popup.png` });
    await held.getByRole('button', { name: 'Entendi' }).click();
    await expect(student.getByText(title)).toHaveCount(0);

    await admin.getByRole('button', { name: 'Atualizar' }).click();
    const card = admin.locator('.submission').filter({ hasText: title });
    await expect(card).toContainText('Texto sintético para a fila.');
    await expect(admin.locator('#approval-count')).toHaveText('1');
    await admin.screenshot({ path: `${artifacts}/admin-approvals.png`, fullPage: true });
    await card.getByRole('button', { name: 'Aprovar', exact: true }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Aprovar' }).click();
    await expect(admin.getByText('Nada esperando análise.')).toBeVisible();

    await student.reload();
    await ready(student);
    await expect(student.getByText(title)).toBeVisible();

    await admin.getByRole('button', { name: /^Conteúdo compartilhado/ }).click();
    await admin.getByRole('button', { name: /^Publicações \(/ }).click();
    await admin.getByRole('checkbox', { name: `Selecionar ${title}` }).check();
    await admin.screenshot({ path: `${artifacts}/admin-content.png` });
    await admin.getByRole('button', { name: 'Apagar selecionados' }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Apagar conteúdo' }).click();
    await expect(admin.locator('#notice')).toContainText('1 item(ns) apagado(s)');
    expect(failures).toEqual([]);
});

test('material retido pode ser aberto no painel antes de aprovar', async ({ browser }) => {
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    const blocked: string[] = [];
    admin.on('console', (entry) => {
        if (/content security|refused to/i.test(entry.text()) && !isEngineNoise(entry.text()))
            blocked.push(entry.text());
    });
    resetAdmin();
    await setupOwner(admin);
    const saved = await admin.request.put('/api/admin/api/approvals/settings', {
        headers: { 'X-Admin-Request': '1' },
        data: { kinds: { material: true } }
    });
    expect(saved.status()).toBe(200);

    const student = await (await browser.newContext()).newPage();
    await login(student);
    await student.goto('/materiais/FGA0146');
    await ready(student);
    await student.getByRole('button', { name: 'Enviar', exact: true }).first().click();
    const upload = student.getByRole('dialog', { name: 'Enviar material' });
    await upload.locator('input[type=file]').setInputFiles({
        name: 'retido.pdf',
        mimeType: 'application/pdf',
        buffer: syntheticPdf('Material retido')
    });
    await upload.getByLabel('Título', { exact: true }).fill('Material que espera análise');
    await upload.getByRole('checkbox', { name: /O arquivo não tem meu nome/ }).check();
    await upload.getByRole('button', { name: 'Enviar material', exact: true }).click();
    const held = student.getByRole('dialog', { name: 'Enviado para análise' });
    await expect(held).toContainText('Seu material');
    await held.getByRole('button', { name: 'Entendi' }).click();

    // Abre a aba uma vez só: reabrir redesenha o cartão no meio do clique em "Ver PDF".
    await admin.goto('/api/admin');
    await admin
        .getByRole('navigation', { name: 'Seções' })
        .getByRole('button', { name: /^Aprovação de envios/ })
        .click();
    const card = admin.locator('.submission').filter({ hasText: 'Material que espera análise' });
    await card.getByRole('button', { name: 'Ver PDF' }).click();
    await expect(card.getByRole('link', { name: 'Abrir o PDF em outra aba' })).toBeVisible();
    await expect(card.locator('iframe.pdf')).toHaveAttribute('src', /^blob:/);
    const download = admin.waitForEvent('download');
    await card.getByRole('button', { name: 'Baixar' }).click();
    expect((await download).suggestedFilename()).toBe('retido.pdf');
    await card.getByRole('button', { name: 'Aprovar', exact: true }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Aprovar' }).click();
    await expect(admin.getByText('Nada esperando análise.')).toBeVisible();
    await student.reload();
    await ready(student);
    await expect(student.getByText('Material que espera análise')).toBeVisible();
    expect(blocked).toEqual([]);
});
