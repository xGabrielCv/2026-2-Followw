import { resetAdmin, setupOwner } from './helpers/admin';
import { onPageError } from './helpers/engine';
import { clippedText, overflowingText } from './helpers/overflow';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.beforeEach(resetAdmin);
test.afterAll(resetAdmin);

const GROUPS = [
    ['curso', 'Meu curso'],
    ['documentos', 'Documentos acadêmicos'],
    ['retrospectivas', 'Retrospectivas'],
    ['estatisticas', 'Estatísticas acadêmicas'],
    ['aparencia', 'Aparência e visualização'],
    ['dados', 'Dados e privacidade']
] as const;

/* oxlint-disable no-await-in-loop -- uma janela de cada vez */
for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 800]
] as const)
    test(`cada grupo da Conta abre numa janela que cabe na tela (${width}px)`, async ({ page }) => {
        const failures: string[] = [];
        onPageError(page, (message) => failures.push(message));
        await page.setViewportSize({ width, height });
        await login(page);
        const account = page.getByRole('region', { name: 'Conta' });
        for (const [slug, label] of GROUPS) {
            await account.getByRole('button', { name: label }).click();
            const dialog = page.getByRole('dialog', { name: label });
            await expect(dialog).toBeVisible();
            await expect(page).toHaveURL(new RegExp(`/perfil\\?conta=${slug}$`));
            const box = (await dialog.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
            expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(
                true
            );
            expect(await overflowingText(page, '[role="dialog"]')).toEqual([]);
            expect(await clippedText(page)).toEqual([]);
            // pelo botão em metade delas; pelo voltar do aparelho na outra
            if (slug.length % 2 === 0) await page.goBack();
            else {
                // a linha de trás pode cair sob o botão Concluir; o app ignora duplo clique rápido
                await page.waitForTimeout(400);
                await dialog.getByRole('button', { name: 'Concluir' }).click();
            }
            await expect(dialog).toBeHidden();
            await expect(page).toHaveURL(/\/perfil$/);
            // a página rola e a próxima linha cai no mesmo ponto: mais rápido que uma pessoa, seria
            // um toque duplo (`lib/second-tap.ts`)
            await page.waitForTimeout(400);
        }
        expect(failures).toEqual([]);
    });
/* oxlint-enable no-await-in-loop */

test('aparência muda na hora, continua depois de recarregar e o endereço reabre a janela', async ({
    page
}) => {
    await login(page);
    await page.goto('/perfil?conta=aparencia');
    await ready(page);
    const dialog = page.getByRole('dialog', { name: 'Aparência e visualização' });
    await dialog.getByRole('button', { name: 'Escuro' }).click();
    await dialog.getByRole('button', { name: '110%' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.reload();
    await ready(page);
    await expect(dialog.getByRole('button', { name: 'Escuro' })).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(dialog.getByRole('slider')).toHaveValue('110');
    await dialog.getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/perfil$/);
});

test('o painel esconde, muda e devolve os grupos e as opções da Conta', async ({ browser }) => {
    test.setTimeout(120_000);
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    onPageError(admin, (message) => failures.push(message));
    await setupOwner(admin);
    await admin.goto('/api/admin#accountmenu');
    await expect(
        admin.getByRole('heading', { name: 'Conta do Perfil', exact: true })
    ).toBeVisible();

    const student = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(student, (message) => failures.push(message));
    await login(student);
    const account = student.getByRole('region', { name: 'Conta' });
    const group = (name: string) => account.getByRole('button', { name, exact: true });
    await expect(group('Retrospectivas')).toBeVisible();

    const open = async (name: string) => {
        const block = admin.locator('details.account-group', {
            has: admin.locator('summary > strong', { hasText: name })
        });
        if (!(await block.evaluate((node: HTMLDetailsElement) => node.open)))
            await block.locator('summary').click();
        return block;
    };
    const save = async () => {
        const saved = admin.waitForResponse(
            (response) =>
                response.url().endsWith('/account-menu') && response.request().method() === 'PUT'
        );
        await admin.getByRole('button', { name: 'Salvar configuração' }).click();
        expect((await saved).ok()).toBe(true);
        await expect(admin.locator('#notice')).toContainText('Conta do Perfil salva');
        await student.reload();
        await ready(student);
    };
    const preview = admin.locator('.account-preview');

    // esconder o grupo leva tudo o que há dentro, e a prévia já mostra antes de salvar
    await (await open('Retrospectivas')).getByLabel('Mostrar o grupo Retrospectivas').uncheck();
    await expect(preview).not.toContainText('Retrospectivas');
    await save();
    await expect(group('Documentos acadêmicos')).toBeVisible();
    await expect(group('Retrospectivas')).toHaveCount(0);

    // esconder só uma opção mantém as outras; sem nenhuma, o grupo some sozinho
    const statistics = await open('Estatísticas acadêmicas');
    await statistics.getByLabel('Mostrar Fonte das estatísticas públicas').uncheck();
    await save();
    await expect(account).toContainText('Compartilhamento e prévia do DPO');
    await open('Estatísticas acadêmicas');
    await statistics.getByLabel('Mostrar Compartilhar índices das turmas').uncheck();
    await statistics.getByLabel('Mostrar Prévia do Anuário DPO').uncheck();
    await expect(statistics.locator('summary')).toContainText('nada à mostra');
    await save();
    await expect(group('Documentos acadêmicos')).toBeVisible();
    await expect(group('Estatísticas acadêmicas')).toHaveCount(0);

    // nome, descrição e grupo de uma opção
    await (
        await open('Meu curso')
    )
        .getByLabel('Grupo de Minhas notas')
        .selectOption({ label: 'Documentos acadêmicos' });
    const documents = await open('Documentos acadêmicos');
    await documents.getByLabel('Nome do grupo').fill('Papéis da UnB');
    await documents.getByLabel('Descrição do grupo').fill('Tudo o que o SIGAA emite');
    await save();
    await expect(account).toContainText('Tudo o que o SIGAA emite');
    await group('Papéis da UnB').click();
    await expect(
        student.getByRole('dialog', { name: 'Papéis da UnB' }).getByRole('button', {
            name: 'Abrir minhas notas'
        })
    ).toBeVisible();

    await admin.getByRole('button', { name: 'Restaurar o padrão' }).click();
    await admin.locator('#confirmation').getByRole('button', { name: 'Restaurar' }).click();
    await expect(admin.locator('#notice')).toContainText('Conta do Perfil no padrão');
    await student.goto('/perfil');
    await ready(student);
    await expect(group('Retrospectivas')).toBeVisible();
    await expect(group('Estatísticas acadêmicas')).toBeVisible();
    expect(failures).toEqual([]);
});

test('o convite para instalar fica no topo do Perfil, e o painel muda o lugar', async ({
    browser
}) => {
    const admin = await (await browser.newContext()).newPage();
    await setupOwner(admin);
    const student = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    await login(student);
    // como o navegador que demora a dizer que o app pode ser instalado
    const offer = () =>
        student.evaluate(() => {
            window.dispatchEvent(
                Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
                    prompt: async () => {},
                    userChoice: Promise.resolve({ outcome: 'dismissed' })
                })
            );
        });
    const invite = student.getByRole('region', { name: 'Instalar Followw' });
    const top = async (name: string) =>
        (await student.getByRole('region', { name, exact: true }).boundingBox())!.y;
    const choose = async (label: string) => {
        await admin.goto('/api/admin#accountmenu');
        await admin.getByLabel('Onde o convite aparece').selectOption({ label });
        await admin.getByRole('button', { name: 'Salvar configuração' }).click();
        await expect(admin.locator('#notice')).toContainText('Conta do Perfil salva');
        const fresh = student.waitForResponse((answer) => answer.url().endsWith('/public/config'));
        await student.goto('/perfil');
        await fresh;
        await ready(student);
        await offer();
    };

    await student.goto('/perfil');
    await ready(student);
    await offer();
    await expect(invite).toBeVisible();
    expect(await top('Instalar Followw')).toBeLessThan(await top('Desempenho'));

    await choose('Embaixo, depois da Conta');
    await expect(invite).toBeVisible();
    expect(await top('Instalar Followw')).toBeGreaterThan(await top('Conta'));

    await choose('Não mostrar');
    await expect(student.getByRole('region', { name: 'Conta', exact: true })).toBeVisible();
    await expect(invite).toHaveCount(0);

    await choose('Em cima, logo abaixo do nome (padrão)');
    await expect(invite).toBeVisible();
    expect(await top('Instalar Followw')).toBeLessThan(await top('Desempenho'));
});

test('a explicação da senha leva à política, e a política volta à entrada', async ({ page }) => {
    await page.goto('/login');
    await ready(page);
    await page.getByRole('button', { name: 'Por que pedimos a senha do SIGAA?' }).click();
    const dialog = page.getByRole('dialog', { name: 'Por que pedimos a senha do SIGAA' });
    await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
        'Por que ela é necessária',
        'Como ela é protegida',
        'Como conferir'
    ]);
    await dialog.getByRole('link', { name: 'política de privacidade' }).click();
    await expect(page).toHaveURL(/\/privacidade#politica-de-privacidade$/);
    await expect(page.getByRole('heading', { name: 'Política de privacidade' })).toBeVisible();
    await page.getByRole('link', { name: 'Voltar' }).click();
    await expect(page).toHaveURL(/\/login$/);
});
