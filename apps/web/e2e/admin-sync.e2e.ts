import { fileURLToPath } from 'node:url';

import { resetAdmin, setupOwner } from './helpers/admin';
import { onPageError } from './helpers/engine';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

const artifacts = fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('painel explica o agendador, mostra os anos do DPO e a parada do Followw', async ({
    browser
}) => {
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1440, height: 900 } })
    ).newPage();
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);
    await admin.goto('/api/admin#sync');
    await admin.getByRole('button', { name: 'Sincronização e catálogos', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Agendador', exact: true })).toBeVisible();
    await expect(admin.getByText('Atualizações automáticas ligadas')).toBeVisible();
    // num passo só: entre achar e medir, o painel pode trocar os cartões, e os antigos medem zero
    const cards = () =>
        admin.evaluate(() =>
            [...document.querySelectorAll('section.source')].map((card) => {
                const { height, bottom } = card.getBoundingClientRect();
                const buttons = card.querySelector('.toolbar.bottom');
                return {
                    height: Math.round(height),
                    gap: Math.round(bottom - (buttons?.getBoundingClientRect().bottom ?? 0))
                };
            })
        );
    const heights = async () => (await cards()).map(({ height }) => height);
    // todos os cartões das fontes com a mesma altura, lado a lado e alinhados
    const boxes = await heights();
    expect(boxes.length).toBe(7);
    expect(boxes[0]).toBeGreaterThan(0);
    expect(new Set(boxes).size).toBe(1);
    // e os botões de cada fonte alinhados no rodapé do cartão
    expect(new Set((await cards()).map(({ gap }) => gap)).size).toBe(1);
    await admin.screenshot({ path: `${artifacts}/admin-sync-cartoes.png`, fullPage: true });

    const dpo = admin.locator('section.source', { hasText: 'Anuário Estatístico do DPO' });
    // os dados abrem no painel lateral: nenhum cartão muda de tamanho e a página não sai do lugar
    const buttons = admin.locator('section.source button.source-data');
    const drawer = admin.locator('#drawer');
    /* oxlint-disable no-await-in-loop -- um painel por vez: cada clique depende do anterior */
    for (let index = 0; index < (await buttons.count()); index += 1) {
        await buttons.nth(index).scrollIntoViewIfNeeded();
        const scroll = await admin.evaluate(() => window.scrollY);
        await buttons.nth(index).click();
        await expect(drawer.locator('h2')).toBeVisible();
        expect(await heights()).toEqual(boxes);
        await drawer.getByRole('button', { name: 'Fechar detalhes' }).click();
        await expect(drawer).not.toBeVisible();
        expect(await admin.evaluate(() => window.scrollY)).toBe(scroll);
    }
    /* oxlint-enable no-await-in-loop */
    await dpo.locator('button.source-data').click();
    await expect(drawer.getByText('Edições do Anuário')).toBeVisible();
    await expect(drawer.getByRole('cell', { name: 'PDF (lido uma vez)' }).first()).toBeVisible();
    await admin.screenshot({ path: `${artifacts}/admin-sync-dpo.png` });
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.screenshot({ path: `${artifacts}/admin-sync-dados-celular.png` });
    await admin.setViewportSize({ width: 1440, height: 900 });
    await drawer.getByRole('button', { name: 'Fechar detalhes' }).click();

    const catalog = admin.locator('section.source', { hasText: 'Catálogo do SIGAA' });
    await catalog.getByRole('combobox', { name: 'Recurso do catálogo' }).selectOption('subjects');
    await expect(catalog.getByText(/Relê todas as disciplinas de uma vez/)).toBeVisible();
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.screenshot({ path: `${artifacts}/admin-sync-celular.png`, fullPage: true });
    await admin.setViewportSize({ width: 1440, height: 900 });

    await admin.getByRole('button', { name: 'Operações e atividade', exact: true }).click();
    await expect(admin.getByRole('heading', { name: 'Execução e parada' })).toBeVisible();
    await admin.getByRole('button', { name: 'Parar o Followw' }).click();
    const confirm = admin.locator('#confirmation');
    await expect(confirm.getByRole('textbox', { name: 'Confirmação textual' })).toBeVisible();
    // sem digitar PARAR nada acontece; e o teste cancela para não derrubar o servidor de testes
    await confirm.getByRole('button', { name: 'Cancelar' }).click();
    await expect(confirm).not.toBeVisible();
    expect(failures).toEqual([]);
});

test('pedidos de material desligados no painel somem da tela do aluno', async ({ browser }) => {
    resetAdmin();
    const admin = await (await browser.newContext()).newPage();
    await setupOwner(admin);
    const headers = { 'X-Admin-Request': '1' };
    const toggle = async (enabled: boolean) =>
        expect(
            (
                await admin.request.put('/api/admin/api/flags/material_requests', {
                    headers,
                    data: { enabled }
                })
            ).status()
        ).toBe(200);
    await toggle(false);
    try {
        const student = await (await browser.newContext()).newPage();
        await login(student);
        await student.goto('/materiais?ver=pedidos');
        await ready(student);
        const tabs = student.getByRole('group', { name: 'Quais matérias mostrar' });
        await expect(tabs.getByRole('button', { name: 'Com material' })).toBeVisible();
        await expect(tabs.getByRole('button', { name: 'Pedidos' })).toHaveCount(0);
        await expect(student.getByRole('button', { name: 'Pedir', exact: true })).toHaveCount(0);
    } finally {
        await toggle(true);
    }
});
