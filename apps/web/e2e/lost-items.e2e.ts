import { canSwipe, omitsCookies } from './helpers/engine';
import { overflowingText } from './helpers/overflow';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

for (const width of [320, 1440]) {
    test(`aviso anônimo, filtros e encerramento em ${width}px`, async ({ page, browser }) => {
        page.setDefaultTimeout(8000);
        await page.setViewportSize({ width, height: 740 });
        await page.goto('/mais');
        await ready(page);
        await page.getByText('Achados e perdidos', { exact: true }).click();
        await expect(page.getByText('Entre com o SIGAA para publicar um aviso')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Encontrei um objeto' })).toHaveCount(0);
        expect(await overflowingText(page)).toEqual([]);
        await login(page);
        await page.goto('/achados-e-perdidos');
        await ready(page);
        const found = width === 320;
        await page
            .getByRole('button', { name: found ? 'Encontrei um objeto' : 'Perdi um objeto' })
            .click();
        // a confirmação "Aviso publicado" também tem o papel de diálogo
        const dialog = page.getByRole('dialog').and(page.locator('[data-slot="dialog-content"]'));
        if (found) {
            await expect(dialog.getByText(/Não marque encontros/)).toBeVisible();
            await dialog.getByRole('button', { name: 'Já entreguei, continuar' }).click();
        }
        await dialog.getByLabel('Objeto', { exact: true }).selectOption('Garrafa');
        await dialog.getByLabel('Campus', { exact: true }).selectOption('darcy');
        await dialog
            .getByLabel(found ? 'Onde encontrou?' : 'Onde perdeu?')
            .selectOption('Biblioteca');
        if (found) {
            await dialog.getByLabel('Onde entregou?').selectOption('other');
            await dialog
                .getByLabel('Local de entrega', { exact: true })
                .fill('Balcão da biblioteca');
        }
        if (found) {
            await dialog.getByLabel('Cor predominante').selectOption('Outra');
            await dialog.getByLabel('Qual cor?').fill('Turquesa');
            const photo = {
                name: 'objeto.png',
                mimeType: 'image/png',
                buffer: Buffer.from(
                    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAADElEQVR4nGNgGB4AAADIAAGtQHYiAAAAAElFTkSuQmCC',
                    'base64'
                )
            };
            const input = dialog.getByLabel('Adicionar fotos');
            await input.setInputFiles([photo, photo, photo, photo, photo]);
            await expect(dialog.getByText(/Seleção recusada/)).toBeVisible();
            await input.setInputFiles([photo, photo, photo, photo]);
            await expect(dialog.getByText(/Você usou campos personalizados/)).toBeVisible();
        }
        await expect(dialog.getByText('Publicar aviso')).toBeDisabled();
        await dialog.getByLabel(/Confirmo que entreguei|Vou procurar/).check();
        if (found) {
            await expect(dialog.getByText('Publicar aviso')).toBeDisabled();
            await dialog.getByLabel(/Confirmo que não incluí/).check();
        }
        expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        const post = page.waitForRequest(
            (req) =>
                req.method() === 'POST' &&
                req.url().endsWith(found ? '/lost-items/photos' : '/lost-items')
        );
        await dialog.getByText('Publicar aviso').click();
        const headers = await (await post).allHeaders();
        if (omitsCookies(page)) expect(headers.cookie).toBeUndefined();
        expect(Boolean(headers['x-followw-permit'])).toBe(true);
        await expect(page.getByRole('article').filter({ hasText: 'Garrafa' })).toBeVisible();
        if (found) {
            await expect(page.getByText(/Turquesa/)).toBeVisible();
            await page.getByLabel('Ver detalhes de Garrafa').click();
            await expect(dialog.getByText('Exclusão automática')).toBeVisible();
            await expect(dialog.getByText('Última atualização')).toBeVisible();
            await expect(dialog.getByText('Balcão da biblioteca')).toBeVisible();
            expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.getByLabel('Ampliar foto').scrollIntoViewIfNeeded();
            await page.getByLabel('Ampliar foto').click();
            await expect(dialog.getByRole('img')).toBeVisible();
            const bounds = await dialog.getByRole('img').boundingBox();
            if (!bounds) throw new Error('Imagem não carregada');
            if (canSwipe(page)) {
                const session = await page.context().newCDPSession(page);
                const y = bounds.y + bounds.height / 2;
                await session.send('Input.dispatchTouchEvent', {
                    type: 'touchStart',
                    touchPoints: [{ x: bounds.x + bounds.width * 0.8, y }]
                });
                await session.send('Input.dispatchTouchEvent', {
                    type: 'touchMove',
                    touchPoints: [{ x: bounds.x + bounds.width * 0.2, y }]
                });
                await session.send('Input.dispatchTouchEvent', {
                    type: 'touchEnd',
                    touchPoints: []
                });
                await session.detach();
            } else await dialog.getByLabel('Próxima foto').click();
            await expect(dialog.getByRole('img', { name: 'Garrafa · foto 2' })).toBeVisible();
            await dialog.getByLabel('Foto anterior').click();
            await dialog.getByLabel('Próxima foto').click();
            await expect(dialog.getByRole('img', { name: 'Garrafa · foto 2' })).toBeVisible();
            await page.keyboard.press('ArrowLeft');
            await expect(dialog.getByRole('img', { name: 'Garrafa · foto 1' })).toBeVisible();
            await dialog.getByLabel('Foto anterior').click();
            await expect(dialog.getByRole('img', { name: 'Garrafa · foto 4' })).toBeVisible();
            await expect
                .poll(() =>
                    dialog
                        .getByRole('img')
                        .evaluate((image) =>
                            image instanceof HTMLImageElement ? image.naturalWidth : 0
                        )
                )
                .toBe(8);
            await page.keyboard.press('Escape');
            await expect(dialog.getByText('Exclusão automática')).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            await page.getByLabel(/Denunciar ou pedir exclusão deste aviso/).click();
            await dialog.getByText('Expõe alguém').click();
            await expect(dialog.locator('textarea')).toHaveCount(0);
            const report = page.waitForResponse(
                (res) => res.url().endsWith('/reports') && res.request().method() === 'POST'
            );
            await dialog.getByText('Enviar pedido').click();
            expect((await report).status()).toBe(201);
            await expect(dialog.getByText(/Pedido enviado/)).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
        }
        await page
            .getByRole('button', { name: found ? 'Perdidos' : 'Encontrados', exact: true })
            .click();
        await expect(page.getByText('Nenhum aviso por aqui')).toBeVisible();
        await page.getByRole('button', { name: 'Todos', exact: true }).click();
        await expect(page.getByText('Gerenciar aviso', { exact: true })).toBeVisible();
        expect(await overflowingText(page)).toEqual([]);
        if (!found) {
            const visitor = await browser.newPage();
            try {
                await visitor.goto(new URL('/achados-e-perdidos', page.url()).href);
                await ready(visitor);
                await visitor.getByLabel('Ver detalhes de Garrafa').click();
                await expect(visitor.getByText('Gerenciar aviso')).toHaveCount(0);
                await visitor.setViewportSize({ width: 320, height: 480 });
                await visitor
                    .getByRole('dialog')
                    .getByLabel('Denunciar ou pedir exclusão deste aviso')
                    .click();
                const report = visitor.getByRole('dialog', { name: 'Denunciar ou pedir exclusão' });
                await expect(report.getByText('Enviar pedido')).toBeVisible();
                await report.getByText('Solicitar correção ou exclusão manual').click();
                await expect(visitor.getByText(/notice:/)).toHaveCount(0);
                await expect(visitor.getByLabel('Título')).toHaveValue(/Garrafa.*Biblioteca/);
                await visitor.getByLabel('Título').fill('Preciso corrigir o aviso');
                await expect(visitor.getByText(/Garrafa.*Biblioteca/)).toBeVisible();
                await expect(visitor.getByText(/Se perdeu a chave de autoria/)).toBeVisible();
                const submitted = visitor.waitForResponse(
                    (response) =>
                        response.url().endsWith('/support/tickets') &&
                        response.request().method() === 'POST'
                );
                await visitor.getByRole('button', { name: 'Enviar', exact: true }).click();
                const response = await submitted;
                expect(response.status()).toBe(201);
                expect(response.request().postDataJSON()).toMatchObject({
                    related_type: 'notice',
                    related_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
                    title: 'Preciso corrigir o aviso'
                });
            } finally {
                await visitor.close();
            }
        }
        const manage = page.getByText('Gerenciar aviso', { exact: true });
        await manage.click();
        await expect(dialog.getByText('Perdi a chave do aviso')).toBeVisible();
        if (found) {
            await dialog.getByText('Corrigir local de entrega').click();
            await dialog
                .getByLabel('Local de entrega', { exact: true })
                .fill('Secretaria da biblioteca');
            await expect(dialog.getByText('Corrigir e renovar')).toBeDisabled();
            await dialog.getByLabel(/Confirmo a entrega/).check();
            await dialog.getByText('Corrigir e renovar').click();
            await expect(page.getByText(/Secretaria da biblioteca/)).toBeVisible();
            await manage.click();
        }
        await dialog.getByText(found ? 'Objeto devolvido ao dono' : 'Recuperei meu objeto').click();
        await expect(page.getByText('Aviso resolvido e arquivado.')).toBeVisible();
        await expect(
            page.getByText(found ? 'Devolvido' : 'Recuperado', { exact: true })
        ).toBeVisible();
        await manage.click();
        await dialog.getByText('Reabrir aviso').click();
        await expect(page.getByText('Aviso ativo novamente.')).toBeVisible();
        await manage.click();
        await dialog.getByText('Excluir definitivamente').click();
        await dialog.getByText('Confirmar exclusão').click();
        await expect(page.getByText('Aviso excluído.')).toBeVisible();
    });
}

test('atualiza os limites do painel e exige nova confirmação ao editar campos livres', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    let count = 2;
    await page.route('**/lost-items/limits', (route) =>
        route.fulfill({ json: { count, total_mb: 7 } })
    );
    await page.goto('/achados-e-perdidos');
    await ready(page);
    await page.getByText('Perdi um objeto', { exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/Até 2 fotos PNG, JPEG ou WebP · 7 MB/)).toBeVisible();
    count = 0;
    await dialog.getByLabel('Objeto', { exact: true }).selectOption('Outro objeto');
    await dialog.getByLabel('Qual objeto?').fill('Pasta');
    await dialog.getByLabel('Campus', { exact: true }).selectOption('other');
    await dialog.getByLabel('Qual campus?').fill('Campus universitário');
    await dialog.getByLabel('Onde perdeu?').selectOption('Outro local');
    await dialog.getByLabel('Qual local?').fill('Auditório');
    const privacy = dialog.getByLabel(/Confirmo que não incluí/);
    await privacy.check();
    await dialog.getByLabel('Qual local?').fill('Auditório principal');
    await expect(privacy).not.toBeChecked();
    await expect(dialog.getByText(/Envio de fotos desativado/)).toBeVisible({ timeout: 19000 });
    await expect(dialog.getByLabel('Adicionar fotos')).toHaveCount(0);
});

test('reflete no mural as mudanças de prazo sem atualizar a página', async ({ page }) => {
    await page.clock.install();
    let archive = 0,
        expiry = 0;
    await page.route('**/api/lost-items?*', (route) =>
        route.fulfill({
            json: { items: [], has_more: false, archive_days: archive, expiry_days: expiry }
        })
    );
    await page.goto('/achados-e-perdidos');
    await ready(page);
    await expect(page.getByText(/3 meses sem atualização/)).toBeVisible();
    archive = 30;
    expiry = 15;
    await page.clock.fastForward(31000);
    await expect(page.getByText(/30 dias sem atualização/)).toBeVisible();
    await expect(page.getByText(/15 dias após a publicação/)).toBeVisible();
});
