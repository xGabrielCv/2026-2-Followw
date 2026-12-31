import { expect, test } from '@playwright/test';

import { omitsCookies } from './helpers/engine';
import { login, ready, syntheticPdf } from './helpers/student';

test('material é enviado sem cookie acadêmico e PDF vira pixels com recursos locais', async ({
    page,
    context
}) => {
    const unexpected: string[] = [];
    await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (!['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol.startsWith('http')) {
            unexpected.push(url.origin);
            return route.abort();
        }
        return route.continue();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/materiais/FGA0146');
    await ready(page);
    await page.getByRole('button', { name: 'Enviar', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Enviar material' });
    await dialog.locator('input[type=file]').setInputFiles({
        name: 'documento-sintetico.pdf',
        mimeType: 'application/pdf',
        buffer: syntheticPdf()
    });
    await dialog.getByLabel('Título', { exact: true }).fill('PDF sintético para prévia');
    await dialog.getByRole('checkbox', { name: /O arquivo não tem meu nome/ }).check();
    const uploaded = page.waitForRequest(
        (request) => request.method() === 'POST' && request.url().endsWith('/api/materials/FGA0146')
    );
    await dialog.getByRole('button', { name: 'Enviar material', exact: true }).click();
    const headers = await (await uploaded).allHeaders();
    if (omitsCookies(page)) expect(headers.cookie).toBeUndefined();
    expect(headers['x-followw-permit']).toBeTruthy();
    await expect(dialog).not.toBeVisible();
    await page.getByRole('button', { name: 'Abrir', exact: true }).first().click();
    const preview = page.getByRole('dialog', { name: 'PDF sintético para prévia' });
    await expect(preview.locator('canvas')).toHaveAttribute('data-rendered', 'true', {
        timeout: 15000
    });
    await expect(preview.getByText('Página 1 de 1', { exact: true })).toBeVisible();
    expect(await preview.locator('iframe, embed, object, a[href^="http"]').count()).toBe(0);
    const size = await preview
        .locator('canvas')
        .evaluate((element) =>
            element instanceof HTMLCanvasElement ? element.width * element.height : 0
        );
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(4_000_000);
    expect(unexpected).toEqual([]);
    expect(await preview.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true
    );
    await preview.getByText('Relatar problema neste arquivo').click();
    await expect(page.getByLabel('Título', { exact: true })).toHaveValue(
        /FGA0146.*PDF sintético para prévia/
    );
    await expect(page.getByText(/material:/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(preview).not.toBeVisible();
});

test('scanner ativo recusa payload suspeito e aceita PDF limpo sem vazar origem', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/materiais/FGA0146');
    await ready(page);
    await page.getByRole('button', { name: 'Enviar', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Enviar material' });
    const eicarHead = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR';
    const eicarTail = '-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
    await dialog.locator('input[type=file]').setInputFiles({
        name: 'suspeito.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(`%PDF-1.4\n% ${eicarHead}${eicarTail}\n%%EOF`, 'utf-8')
    });
    await dialog.getByLabel('Título', { exact: true }).fill('Tentativa com assinatura suspeita');
    await dialog.getByRole('checkbox', { name: /O arquivo não tem meu nome/ }).check();
    const rejected = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/api/materials/FGA0146')
    );
    await dialog.getByRole('button', { name: 'Enviar material', exact: true }).click();
    expect((await rejected).status()).toBe(422);
    await expect(dialog).toBeVisible();

    await dialog.locator('input[type=file]').setInputFiles({
        name: 'limpo.pdf',
        mimeType: 'application/pdf',
        buffer: syntheticPdf('Limpo apos scanner')
    });
    await dialog.getByLabel('Título', { exact: true }).fill('PDF limpo após recusa');
    const accepted = page.waitForResponse(
        (response) =>
            response.request().method() === 'POST' &&
            response.url().endsWith('/api/materials/FGA0146')
    );
    await dialog.getByRole('button', { name: 'Enviar material', exact: true }).click();
    expect((await accepted).status()).toBe(201);
    await expect(dialog).not.toBeVisible();
});

test('pedido de material: busca a matéria, escolhe opções e o envio atende o pedido', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/materiais?ver=pedidos');
    await ready(page);
    await page.getByRole('button', { name: 'Pedir', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Pedir material' });
    // a matéria que o aluno cursa vem num toque, já com o semestre
    await ask.getByRole('button', { name: /FGA0146/ }).click();
    await expect(ask.getByText(/Você cursa em/)).toBeVisible();
    await ask.getByRole('button', { name: 'Prova 2', exact: true }).click();
    await ask.getByRole('button', { name: 'Em branco' }).click();
    await ask.getByRole('button', { name: 'Antes da próxima prova' }).click();
    await ask.getByRole('button', { name: 'Fazer o pedido' }).click();
    await expect(ask).not.toBeVisible();
    await expect(
        page.getByRole('list', { name: 'Pedidos abertos' }).getByText(/Prova 2/)
    ).toBeVisible();
    await page.screenshot({ path: '../../.local/e2e-artifacts/pedidos.png', fullPage: true });

    await page.goto('/materiais/FGA0146');
    await ready(page);
    await page.getByRole('button', { name: 'Enviar este material' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Atender pedido' });
    await dialog.locator('input[type=file]').setInputFiles({
        name: 'prova2.pdf',
        mimeType: 'application/pdf',
        buffer: syntheticPdf('Prova 2 para o pedido')
    });
    await dialog.getByRole('checkbox', { name: /O arquivo não tem meu nome/ }).check();
    await dialog.getByRole('button', { name: 'Enviar material', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByText('pedido atendido').first()).toBeVisible();
});

test('pedido de outra atividade: campo manual com aviso, confirmação e barreira de dado pessoal', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/materiais?ver=pedidos');
    await ready(page);
    await page.getByRole('button', { name: 'Pedir', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Pedir material' });
    // busca com várias palavras mostra só o que combina com todas
    await ask.getByLabel(/Ou busque outra matéria/).fill('estrutura de dados 1');
    const found = ask.getByRole('list', { name: 'Sugestões de matéria' });
    await expect(found.getByRole('button', { name: /FGA0146/ })).toBeVisible();
    await expect(found.getByRole('button', { name: /FGA0030/ })).toHaveCount(0);
    await found.getByRole('button', { name: /FGA0146/ }).click();
    await ask.getByRole('button', { name: 'Outra atividade' }).click();
    await expect(ask.getByText(/campo de escrita manual/)).toBeVisible();
    const send = ask.getByRole('button', { name: 'Fazer o pedido' });
    await expect(send).toBeDisabled();
    await ask.getByLabel('Descreva a atividade').fill('meu cpf 123.456.789-09');
    await ask.getByRole('checkbox', { name: /Confirmo que o texto/ }).check();
    await send.click();
    await expect(page.getByRole('dialog', { name: 'Dado pessoal identificado' })).toBeVisible();
    await page.screenshot({ path: '../../.local/e2e-artifacts/pedido-outro.png' });
});

test('pedido de outra pessoa tem botão Denunciar com motivo próprio, o seu não', async ({
    page,
    browser,
    baseURL
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/materiais?ver=pedidos');
    await ready(page);
    await page.getByRole('button', { name: 'Pedir', exact: true }).click();
    const ask = page.getByRole('dialog', { name: 'Pedir material' });
    await ask.getByRole('button', { name: /FGA0146/ }).click();
    await ask.getByRole('button', { name: 'Lista de exercícios', exact: true }).click();
    await ask.getByRole('button', { name: 'Fazer o pedido' }).click();
    await expect(ask).not.toBeVisible();
    const open = page.getByRole('list', { name: 'Pedidos abertos' });
    await expect(open.getByText(/Lista de exercícios/).first()).toBeVisible();
    // quem pediu fecha o próprio pedido, mas não o denuncia
    await expect(open.getByRole('button', { name: 'Denunciar', exact: false })).toHaveCount(0);

    // outro aparelho (outro cofre local): o pedido não é dele
    const other = await browser.newContext({ baseURL: baseURL ?? undefined });
    try {
        const second = await other.newPage();
        await second.setViewportSize({ width: 390, height: 844 });
        await login(second);
        await second.goto('/materiais?ver=pedidos');
        await ready(second);
        const report = second
            .getByRole('list', { name: 'Pedidos abertos' })
            .getByRole('button', { name: /Denunciar ou pedir exclusão deste pedido de material/ })
            .first();
        await expect(report).toBeVisible();
        await expect(report).toContainText('Denunciar');
        await report.click();
        const dialog = second.getByRole('dialog', { name: 'Denunciar ou pedir exclusão' });
        // o motivo próprio dos pedidos vem primeiro; "Direitos autorais" não se aplica
        await expect(
            dialog.getByRole('button', { name: 'Pedido indevido', pressed: true })
        ).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Direitos autorais' })).toHaveCount(0);
        await second.screenshot({
            path: '../../.local/e2e-artifacts/pedido-denuncia.png',
            fullPage: true
        });
        const sent = second.waitForResponse(
            (response) => response.url().endsWith('/api/reports') && response.status() === 201
        );
        await dialog.getByRole('button', { name: 'Enviar pedido' }).click();
        await sent;
        await expect(dialog.getByText(/Pedido enviado/)).toBeVisible();
    } finally {
        await other.close();
    }
});
