import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { resetAdmin } from './helpers/admin';
import { isEngineNoise, onPageError } from './helpers/engine';
import { ready } from './helpers/student';
import { expect, test } from './helpers/test';

const password = 'senha-sintetica-apenas-para-e2e';
const artifacts =
    process.env.FOLLOWW_E2E_ARTIFACTS ??
    fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

function totp(secret: string) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = Array.from(secret)
        .map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0'))
        .join('');
    const bytes = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const digest = createHmac('sha1', bytes).update(counter).digest();
    const offset = digest[digest.length - 1] & 15;
    return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);
test('Owner cadastra MFA, administra equipe e moderador só acessa o permitido', async ({
    page
}) => {
    const failures: string[] = [];
    onPageError(page, (message) => failures.push(message));
    page.on('console', (entry) => {
        if (
            entry.type() === 'error' &&
            !isEngineNoise(entry.text()) &&
            /content security|refused to|uncaught/i.test(entry.text())
        )
            failures.push(entry.text());
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/api/admin');
    await expect(page.getByRole('heading', { name: 'Criar o acesso do Owner' })).toBeVisible();
    await page.getByLabel('Pseudônimo', { exact: true }).fill('owner-sintetico');
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByLabel('Repita a senha').fill(password);
    await page.getByRole('button', { name: 'Cadastrar e configurar MFA' }).click();
    await expect(page.getByRole('heading', { name: 'Configure seu autenticador' })).toBeVisible();
    expect((await page.request.get('/api/admin/api/overview')).status()).toBe(401);
    await page.getByText('Configurar sem QR', { exact: true }).click();
    const secret = (await page.locator('#qr-area code').textContent())!;
    await expect(page.getByAltText('QR para cadastrar o autenticador')).toBeVisible();
    await page.getByLabel('Código do autenticador ou recuperação').fill(totp(secret));
    await page.getByRole('button', { name: 'Confirmar autenticador' }).click();
    await expect(
        page.getByRole('heading', { name: 'Guarde seus códigos de recuperação' })
    ).toBeVisible();
    await expect(page.locator('.recovery-codes code')).toHaveCount(10);
    await page.getByRole('button', { name: 'Guardei os códigos' }).click();
    await expect(page.locator('#app')).toHaveClass('ready');
    await expect(page.locator('#main')).toContainText('Visão geral');
    expect(await page.locator('body').textContent()).not.toContain(secret);
    await page.screenshot({ path: `${artifacts}/admin-desktop-light.png`, fullPage: true });
    await page.getByRole('button', { name: 'Alternar tema' }).click();
    await page.screenshot({ path: `${artifacts}/admin-desktop-dark.png`, fullPage: true });
    await page.getByRole('button', { name: 'Sistema e armazenamento', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Saúde e latência' })).toBeVisible();
    await expect(page.locator('#main')).toContainText('PostgreSQL respondeu');
    await expect(page.locator('#main')).toContainText('Ativar lembretes');
    // Cada opção tem uma bolinha "?" que explica sem abrir janela; no toque ela não aciona a opção.
    const flagHelp = page.getByText('Envio de materiais').locator('.help');
    await flagHelp.hover();
    await expect(page.locator('#help-bubble')).toContainText('enviar arquivos');
    await flagHelp.click();
    await expect(page.getByRole('switch', { name: 'Envio de materiais' })).toBeChecked();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Primeiro e último dia de aula: cadastro manual e volta ao automático.
    const current = page.locator('.dates-editor tr.current');
    const lastDay = current.locator('input[type="date"]').nth(1);
    const automatic = await lastDay.inputValue();
    const changed = new Date(`${automatic}T12:00:00Z`);
    changed.setUTCDate(changed.getUTCDate() + 1);
    await lastDay.fill(changed.toISOString().slice(0, 10));
    await current.getByRole('button', { name: 'Salvar datas' }).click();
    await page.locator('#confirmation').getByRole('button', { name: 'Confirmar' }).click();
    await expect(current).toContainText('Manual');
    await expect(current.locator('input[type="date"]').nth(1)).toHaveValue(
        changed.toISOString().slice(0, 10)
    );
    await current.getByRole('button', { name: 'Voltar ao automático' }).click();
    await page.locator('#confirmation').getByRole('button', { name: 'Confirmar' }).click();
    await expect(current).toContainText('Automática');
    await expect(current.locator('input[type="date"]').nth(1)).toHaveValue(automatic);
    await page.getByText('Metade do semestre', { exact: true }).click();
    await expect(
        page.getByLabel('Intervalo entre exibições (sessões)', { exact: true })
    ).toBeVisible();
    await page.getByLabel('Intervalo entre exibições (sessões)', { exact: true }).fill('4');
    const savedAlert = page.waitForResponse(
        (response) =>
            response.url().endsWith('/api/admin/api/alert') && response.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: 'Salvar configuração', exact: true }).click();
    expect((await savedAlert).status()).toBe(200);
    await expect(page.locator('#notice')).toContainText('Configuração do aviso salva');
    expect(
        (await (await page.request.get('/api/admin/api/alert')).json()).config.mid_semester_every_n
    ).toBe(4);
    await page.getByText('Metade do semestre', { exact: true }).click();
    await page.screenshot({ path: `${artifacts}/admin-alert-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    const alertPanel = page.locator('.alert-settings').filter({
        has: page.getByRole('heading', { name: 'Lembretes de avaliações e compartilhamento' })
    });
    expect(
        await alertPanel.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
    ).toBe(true);
    await alertPanel.screenshot({ path: `${artifacts}/admin-alert-mobile.png` });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Redefinir estatísticas…' }).click();
    const reset = page.getByRole('dialog', { name: 'Detalhes' });
    await expect(reset).toContainText('Não será apagado');
    await expect(reset).toContainText('log de auditoria');
    await reset.getByRole('button', { name: 'Redefinir selecionados' }).click();
    await expect(page.locator('#notice')).toContainText('Digite REDEFINIR');
    await reset.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: 'Operações e atividade', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Operações e atividade' })).toBeVisible();
    await expect(page.locator('#main')).toContainText('Pedidos agora');
    await expect(page.locator('#main')).toContainText('Modo de manutenção');
    await expect(page.locator('#main')).toContainText('O painel não reinicia nada');
    await page.getByRole('button', { name: 'Sistema e armazenamento', exact: true }).click();
    // Cartões e links ficam em grupos fechados; abre todos.
    const openAll = page.getByRole('button', { name: 'Abrir ou fechar tudo' });
    await expect(openAll).toHaveCount(2);
    await openAll.first().click();
    await openAll.last().click();
    const materialsToggle = page.getByRole('checkbox', {
        name: 'Material das matérias',
        exact: true
    });
    const saveOrganization = page.getByRole('button', { name: 'Salvar organização' });
    const preview = page.getByLabel('Formato da prévia');
    await preview.selectOption('3');
    await expect(preview).toHaveValue('3');
    const previewGrid = page.locator('.menu-preview').first();
    const columns = () =>
        previewGrid.evaluate(
            (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length
        );
    expect(await columns()).toBe(3);
    await preview.selectOption('2');
    expect(await columns()).toBe(2);
    await materialsToggle.uncheck();
    await saveOrganization.click();
    await expect(page.locator('#notice')).toContainText('Organização');
    const publicMenu = await page.context().newPage();
    await publicMenu.goto('/mais');
    await expect(publicMenu.getByRole('navigation', { name: 'Comunidade' })).toBeVisible();
    await expect(publicMenu.getByRole('link', { name: /Material das matérias/ })).toHaveCount(0);

    const community = page
        .locator('details')
        .filter({
            has: page.locator('select[aria-label="Aba de destino de Material das matérias"]')
        })
        .last();
    // o painel redesenha a lista depois de salvar e pode fechar a categoria recém-aberta
    await expect(async () => {
        if ((await community.getAttribute('open')) === null)
            await community.locator('summary').click();
        await materialsToggle.check({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await community.getByRole('button', { name: 'Subir categoria' }).click();
    await page.getByLabel('Aba de destino de Material das matérias').selectOption('Ajuda');
    await saveOrganization.click();
    await expect
        .poll(async () => {
            const config = await (await page.request.get('/api/public/config')).json();
            return [
                Object.keys(config.menu_order)[0],
                config.menu_order.Ajuda.at(-1),
                config.menu.materiais
            ];
        })
        .toEqual(['Comunidade', 'materiais', true]);

    await page.getByRole('button', { name: 'Restaurar padrão da aba Mais' }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Restaurar', exact: true })
        .click();
    await expect
        .poll(async () => {
            const config = await (await page.request.get('/api/public/config')).json();
            return [
                Object.keys(config.menu_order)[0],
                config.menu_order.Comunidade[2],
                config.menu.automatricula
            ];
        })
        .toEqual(['Planejamento', 'materiais', false]);
    await openAll.first().click();
    const mapsToggle = page.getByRole('checkbox', { name: 'Mapas dos campi', exact: true });
    await mapsToggle.uncheck();
    await expect
        .poll(
            async () => (await (await page.request.get('/api/public/config')).json()).menu.unb_mapas
        )
        .toBe(false);
    await publicMenu.goto('/mural-unb');
    await expect(
        publicMenu.getByRole('button', { name: 'Mapas dos campi', exact: true })
    ).toHaveCount(0);
    await expect(
        publicMenu.getByRole('button', { name: 'Assistência estudantil', exact: true })
    ).toBeVisible();
    await page.bringToFront();
    const calendarOrder = page.locator('button[aria-label="Subir Calendário da graduação"]');
    const muralMenu = page.locator('details').filter({ has: calendarOrder }).last();
    if ((await muralMenu.getAttribute('open')) === null) await muralMenu.locator('summary').click();
    await calendarOrder.click({ timeout: 5000 });
    await expect
        .poll(async () => {
            const config = await (await page.request.get('/api/public/config')).json();
            return config.menu_order['Mural UnB'][0];
        })
        .toBe('unb_calendario');
    await page.getByRole('searchbox', { name: 'Procurar um link' }).fill('TCC e depósito');
    const tccUrl = page.getByRole('textbox', {
        name: 'Mural UnB · TCC e depósito na biblioteca',
        exact: true
    });
    await tccUrl.fill('https://bdm.unb.br/');
    await tccUrl.locator('..').getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect
        .poll(async () => {
            const config = await (await page.request.get('/api/public/config')).json();
            return config.unb_links.unb_tcc;
        })
        .toBe('https://bdm.unb.br/');
    await publicMenu.reload();
    await ready(publicMenu);
    await publicMenu
        .getByRole('button', { name: 'TCC e depósito na biblioteca', exact: true })
        .click();
    await publicMenu.getByText('Depósito de TCC (BDM)').click();
    await expect(publicMenu.getByRole('link', { name: 'Abrir página externa' })).toHaveAttribute(
        'href',
        'https://bdm.unb.br/'
    );
    const channels = page
        .getByRole('heading', { name: 'Canais oficiais da UnB', exact: true })
        .locator('..');
    await channels.getByRole('button', { name: 'Adicionar canal' }).click();
    const channel = channels.getByRole('group').last();
    await channel.getByLabel('Título', { exact: true }).fill('Canal institucional de teste');
    await channel.getByLabel('Link', { exact: true }).fill('https://t.me/canal_exemplo');
    await channel.getByLabel('Página da UnB que divulga o canal').fill('https://bce.unb.br/');
    await channels.getByRole('button', { name: 'Salvar canais' }).click();
    await expect(page.locator('#notice')).toContainText('Canais oficiais salvos.');
    await publicMenu.reload();
    await ready(publicMenu);
    await publicMenu.getByRole('button', { name: 'Canais oficiais da UnB', exact: true }).click();
    await expect(
        publicMenu.getByRole('dialog').getByText('Canal institucional de teste')
    ).toBeVisible();
    await publicMenu.close();
    await page.getByRole('button', { name: 'Sincronização e catálogos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sincronização e catálogos' })).toBeVisible();
    await page.locator('input[name="restaurant_time"]').fill('05:30');
    await page.getByRole('button', { name: 'Salvar configuração', exact: true }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Configuração salva');
    const sync = await (await page.request.get('/api/admin/api/sync')).json();
    expect(sync.settings).toMatchObject({
        restaurant_time: '05:30'
    });
    await page.screenshot({ path: `${artifacts}/admin-sync-desktop.png`, fullPage: true });
    await page.getByLabel('Selecionar JSON do calendário').setInputFiles({
        name: 'calendario-exemplo.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
            JSON.stringify({
                semesters: {
                    '2032.1': {
                        semester: '2032.1',
                        name: 'Calendário sintético',
                        period: { start: '2032-03-01', end: '2032-07-30' },
                        classes: { start: '2032-03-15', end: '2032-07-20', instructional_days: 100 }
                    }
                }
            })
        )
    });
    await expect(page.locator('#notice')).toContainText('Arquivo lido');
    await page.getByText('Ajustes avançados (JSON)').click();
    await page.getByRole('button', { name: 'Salvar calendário', exact: true }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Calendário customizado salvo');
    const savedCalendar = await (await page.request.get('/api/public/config')).json();
    expect(savedCalendar.calendar['2032.1'].classes.instructional_days).toBe(100);
    await page.getByRole('combobox', { name: 'Recurso do catálogo' }).selectOption('professors');
    await page.getByRole('button', { name: 'Atualizar catálogo agora' }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Sincronização iniciada');
    await expect
        .poll(
            async () =>
                (await page.request.get('/api/admin/api/sync/history')).json().then((data) =>
                    data.items.some(
                        (run: { resource: string; status: string }) =>
                            run.resource === 'professors' &&
                            // a mesma lista de docentes de antes termina como "sem mudanças"
                            ['success', 'unchanged'].includes(run.status)
                    )
                ),
            { timeout: 30_000 }
        )
        .toBe(true);
    await page.getByRole('button', { name: 'Registros técnicos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Registros técnicos' })).toBeVisible();
    await page.screenshot({ path: `${artifacts}/admin-logs-desktop.png`, fullPage: true });
    await expect(page.locator('#main')).not.toContainText('Não foi possível carregar');
    await page.getByRole('button', { name: 'Dados de demonstração', exact: true }).click();
    await expect(
        page.getByRole('button', { name: 'Ativar demonstração', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Ativar demonstração', exact: true }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(
        page.getByRole('button', { name: 'Carregar demonstração', exact: true })
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Carregar demonstração', exact: true }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#main')).toContainText('Há dados de demonstração carregados.');
    await page.getByRole('button', { name: 'Ver prévia', exact: true }).click();
    await expect(
        page.getByRole('heading', { name: 'Prévia da demonstração', exact: true })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Recarregar demonstração', exact: true }).click();
    await page
        .getByRole('textbox', { name: 'Confirmação textual' })
        .fill('RECARREGAR DEMONSTRAÇÃO');
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Demonstração recarregada');
    await page.getByRole('button', { name: 'Limpar demonstração', exact: true }).click();
    await page.getByRole('textbox', { name: 'Confirmação textual' }).fill('LIMPAR DEMONSTRAÇÃO');
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#main')).toContainText('Nenhum dado de demonstração carregado.');
    expect(
        (await page.request.get('/api/forum/40000000-0000-4000-8000-000000000001')).status()
    ).toBe(200);
    await page.setViewportSize({ width: 320, height: 740 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
    );
    await page.screenshot({ path: `${artifacts}/admin-demo-320.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: `${artifacts}/admin-operations.png`, fullPage: true });
    await page.getByRole('button', { name: 'Equipe e permissões', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Equipe administrativa' })).toBeVisible();
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Detalhes' });
    await drawer.getByLabel('Pseudônimo', { exact: true }).fill('moderador-sintetico');
    await drawer.getByLabel('Senha inicial (12+ caracteres)', { exact: true }).fill(password);
    await drawer.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(page.locator('#main')).toContainText('moderador-sintetico');
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await drawer.getByLabel('Pseudônimo', { exact: true }).fill('administrador-sintetico');
    await drawer.getByLabel('Senha inicial (12+ caracteres)', { exact: true }).fill(password);
    await drawer
        .getByRole('combobox', { name: 'Cargo', exact: true })
        .selectOption('administrator');
    await drawer.getByRole('button', { name: 'Criar conta', exact: true }).click();
    await expect(page.locator('#main')).toContainText('administrador-sintetico');
    await page.getByRole('button', { name: 'Limites da comunidade', exact: true }).click();
    await expect(page.locator('#main')).toContainText('50 GB');
    await expect(page.locator('#main')).toContainText('yara-x');
    const versionBefore = (await (await page.request.get('/api/public/config/version')).json())
        .parts.config;
    await page.getByRole('spinbutton', { name: /^MB por arquivo/ }).fill('19');
    await page.getByRole('spinbutton', { name: /^Arquivos por matéria/ }).fill('20');
    await page.getByRole('spinbutton', { name: /^MB por matéria/ }).fill('24');
    await page.getByRole('button', { name: 'Salvar limites', exact: true }).click();
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Limites atualizados');
    const versionAfter = (await (await page.request.get('/api/public/config/version')).json()).parts
        .config;
    expect(versionAfter).toBeTruthy();
    expect(versionAfter).not.toBe(versionBefore);
    const publicMaterials = await page.context().newPage();
    await publicMaterials.goto('/materiais/FGA0146');
    await expect(publicMaterials.getByText('/ 24 MB', { exact: true })).toBeVisible();
    await expect(publicMaterials.getByRole('meter', { name: 'Arquivos' })).toHaveAttribute(
        'max',
        '20'
    );
    await expect(publicMaterials.getByRole('meter', { name: 'Espaço' })).toHaveAttribute(
        'max',
        String(24 * 1024 * 1024)
    );
    await publicMaterials.close();
    const reported = await page.request.post('/api/reports', {
        data: {
            target_type: 'post',
            target_id: '40000000-0000-4000-8000-000000000001',
            reason: 'spam',
            message: 'Pedido sintético de conferência'
        }
    });
    expect(reported.status()).toBe(201);
    await page.getByRole('button', { name: /^Moderação/ }).click();
    await expect(page.locator('#main')).toContainText('Envios recusados pela segurança');
    await page
        .getByRole('searchbox', { name: 'Buscar mensagem, motivo ou ID do conteúdo', exact: true })
        .fill('conferencia');
    // Com a rede lenta, a lista antiga fica travada: o que se marcasse nela sumiria no redesenho.
    await page.route(/reports\?.*q=conferencia/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
    });
    await page.getByRole('button', { name: 'Buscar', exact: true }).first().click();
    await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'true');
    await page
        .getByRole('checkbox', { name: /^Selecionar denúncia/ })
        .first()
        .check();
    await page.getByRole('button', { name: 'Recusar selecionados', exact: true }).first().click();
    await page
        .locator('#confirmation')
        .getByLabel('Motivo', { exact: true })
        .fill('Conteúdo sintético permitido após revisão');
    await page
        .locator('#confirmation')
        .getByRole('button', { name: 'Confirmar decisão', exact: true })
        .click();
    await expect(page.locator('#notice')).toContainText('Decisão registrada');
    await page.getByRole('button', { name: 'Recusadas', exact: true }).click();
    await page.getByText('Histórico de decisões', { exact: true }).click();
    await expect(page.locator('#main')).toContainText('Conteúdo sintético permitido após revisão');
    await page.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await page.getByLabel('Ação', { exact: true }).fill('report.reject');
    await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await expect(page.locator('#main')).toContainText('Conteúdo sintético permitido após revisão');
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await page.getByLabel('Pseudônimo', { exact: true }).fill('moderador-sintetico');
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await page.getByText('Configurar sem QR', { exact: true }).click();
    const moderatorSecret = (await page.locator('#qr-area code').textContent())!;
    await page.getByLabel('Código do autenticador ou recuperação').fill(totp(moderatorSecret));
    await page.getByRole('button', { name: 'Confirmar autenticador' }).click();
    await page.getByRole('button', { name: 'Guardei os códigos' }).click();
    await expect(
        page.getByRole('button', { name: 'Equipe e permissões', exact: true })
    ).toBeHidden();
    await expect(
        page.getByRole('button', { name: 'Sistema e armazenamento', exact: true })
    ).toBeHidden();
    expect((await page.request.get('/api/admin/api/accounts')).status()).toBe(403);
    await expect(page.locator('#main')).toContainText('Moderação');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${artifacts}/admin-mobile.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
    );
    expect(failures).toEqual([]);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await page.getByLabel('Pseudônimo', { exact: true }).fill('administrador-sintetico');
    await page.getByLabel('Senha', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continuar', exact: true }).click();
    await page.getByText('Configurar sem QR', { exact: true }).click();
    const administratorSecret = (await page.locator('#qr-area code').textContent())!;
    await page.getByLabel('Código do autenticador ou recuperação').fill(totp(administratorSecret));
    await page.getByRole('button', { name: 'Confirmar autenticador' }).click();
    await page.getByRole('button', { name: 'Guardei os códigos' }).click();
    await page.getByRole('button', { name: 'Equipe e permissões', exact: true }).click();
    await page.getByRole('button', { name: 'Nova conta', exact: true }).click();
    await expect(
        drawer.getByRole('combobox', { name: 'Cargo', exact: true }).locator('option')
    ).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Minha segurança', exact: true }).click();
    await expect(
        page.getByRole('heading', { name: 'Transferir a instalação', exact: true })
    ).toHaveCount(0);
    expect(
        (
            await page.request.post('/api/admin/api/maintenance', {
                headers: { 'X-Admin-Request': '1' }
            })
        ).status()
    ).toBe(403);
    expect(failures).toEqual([]);
});
