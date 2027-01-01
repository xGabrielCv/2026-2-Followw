import { onPageError } from './helpers/engine';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

const SCREENS = [
    '/',
    '/turmas',
    '/calendario',
    '/ru',
    '/buscar',
    '/mais',
    '/perfil',
    '/perfil?conta=aparencia',
    '/perfil/dados',
    '/perfil/simulador',
    '/simulador',
    '/simulador-pas',
    '/faltas',
    '/formatura',
    '/equivalencias',
    '/comparar-cursos',
    '/estatisticas',
    '/grupos',
    '/avaliacoes',
    '/materiais',
    '/comunidade',
    '/estagios',
    '/mural-unb',
    '/guias',
    '/achados-e-perdidos',
    '/professores/1000001',
    '/cursos/1',
    '/suporte',
    '/privacidade'
];

test('nenhuma tela quebra ao ser montada no servidor', async ({ page }) => {
    test.setTimeout(180_000);
    const broken: string[] = [];
    onPageError(page, (message) => broken.push(`${page.url()}: ${message}`));
    await login(page);
    // oxlint-disable no-await-in-loop -- uma tela de cada vez, para saber de quem é o erro
    for (const path of SCREENS) {
        await page.goto(path);
        await ready(page);
    }
    // oxlint-enable no-await-in-loop
    expect(broken).toEqual([]);
});

test('reabrir telas com dados salvos no navegador não refaz a página', async ({ page }) => {
    test.setTimeout(240_000);
    const mismatches: string[] = [];
    onPageError(page, (message) => {
        if (/hydrat/i.test(message)) mismatches.push(`${page.url()}: ${message}`);
    });
    // só o Chromium mede quanto a tela pula; acima de 0,1 já se erra o toque
    await page.addInitScript(() => {
        new PerformanceObserver((list) => {
            const total = list
                .getEntries()
                .reduce((sum, entry) => sum + ('value' in entry ? Number(entry.value) : 0), 0);
            const shown = Number(document.documentElement.dataset.jumps ?? 0);
            document.documentElement.dataset.jumps = String(shown + total);
        }).observe({ type: 'layout-shift', buffered: true });
    });
    const jumping: string[] = [];
    await login(page);
    // a primeira visita grava o cache; a segunda abre com ele já no navegador
    // em sequência de propósito: cada abertura depende do cache deixado pela anterior
    // oxlint-disable no-await-in-loop
    for (const path of SCREENS) {
        await page.goto(path);
        await ready(page);
        await page.waitForLoadState('networkidle');
        await page.reload();
        await ready(page);
        await page.waitForLoadState('networkidle');
        const jumps = await page.evaluate(() => Number(document.documentElement.dataset.jumps));
        if (jumps > 0.1) jumping.push(`${path}: ${jumps.toFixed(2)}`);
    }
    expect(mismatches).toEqual([]);
    expect(jumping).toEqual([]);
});

test('a nota do docente já vem na primeira resposta', async ({ request }) => {
    const page = await (await request.get('/professores/1000001')).text();
    expect(page).toContain('Nota média');
    expect(page).toContain('Aprovação e reprovação');
    expect(page).not.toContain('Carregando avaliações');
    expect(page).not.toContain('Carregando índices');
});

test('o que se digita antes de a tela terminar de carregar não se perde', async ({ page }) => {
    // internet lenta: o formulário já aparece, mas o código dele ainda está a caminho
    const slow = Promise.withResolvers<void>();
    await page.route(/\/(assets\/login-|src\/routes\/login\.tsx)/, async (route) => {
        await slow.promise;
        await route.continue();
    });
    await page.goto('/login', { waitUntil: 'commit' });
    const registration = page.getByRole('textbox', { name: 'Matrícula', exact: true });
    await registration.pressSequentially('251000000');
    slow.resolve();
    await expect(page.locator('body')).toHaveAttribute('data-app-ready', 'true');
    // o campo só mostra a senha quando a tela já responde
    await expect(async () => {
        await page.getByRole('button', { name: 'Mostrar senha' }).click({ timeout: 500 });
        await expect(page.getByLabel('Senha do SIGAA', { exact: true })).toHaveAttribute(
            'type',
            'text',
            { timeout: 500 }
        );
    }).toPass();
    await page.getByLabel('Senha do SIGAA', { exact: true }).fill('simulada123');
    await expect(registration).toHaveValue('251000000');
});

test('a rolagem feita antes de a tela terminar de carregar não volta ao topo', async ({ page }) => {
    const slow = Promise.withResolvers<void>();
    await page.route(/\/(assets\/.*\.js|src\/router\.tsx)/, async (route) => {
        await slow.promise;
        await route.continue();
    });
    await page.goto('/mais', { waitUntil: 'commit' });
    await expect(page.getByRole('link', { name: /Suporte e ajuda/ })).toBeVisible();
    const position = () => page.evaluate(() => Math.round(scrollY));
    await expect(async () => {
        await page.evaluate(() => scrollTo(0, 400));
        expect(await position()).toBe(400);
    }).toPass();
    slow.resolve();
    await expect(page.locator('body')).toHaveAttribute('data-app-ready', 'true');
    // a tela seguinte abre do topo, e voltar devolve a pessoa ao ponto em que ela estava
    expect(await position()).toBe(400);
    await page.evaluate(() =>
        document.querySelector<HTMLAnchorElement>('main a[href="/guias"]')?.click()
    );
    await expect(page).toHaveURL(/guias/);
    await expect.poll(position).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL(/mais/);
    await expect.poll(position).toBe(400);
});

test('trocar de tela antes de a anterior terminar de carregar não abre em branco', async ({
    page
}) => {
    // oxlint-disable no-await-in-loop -- a pressa entre uma e outra é o que se testa
    for (let time = 0; time < 5; time++) {
        await page.goto('/mais', { waitUntil: 'commit' });
        await page.goto('/mais');
        await page.goto('/guias');
        await ready(page);
        await expect(page.getByRole('heading', { name: 'Guias' }).first()).toBeVisible();
    }
    // oxlint-enable no-await-in-loop
});

test.describe('com um pedaço da tela a caminho', () => {
    // senão o arquivo guardado chega pelo service worker, sem passar pela rede segurada aqui
    test.use({ serviceWorkers: 'block' });

    test('"Minha conta" do RU fica no lugar enquanto o restante da tela carrega', async ({
        page
    }) => {
        await login(page);
        const slow = Promise.withResolvers<void>();
        await page.route(/RestaurantAccount/, async (route) => {
            await slow.promise;
            await route.continue();
        });
        await page.goto('/ru');
        await ready(page);
        const account = page.getByRole('region', { name: 'Minha conta' });
        await expect(account).toBeVisible();
        const before = await account.boundingBox();
        slow.resolve();
        const card = account.getByRole('button', { name: 'Ver QR code da carteirinha' });
        await expect(card).toBeEnabled();
        expect((await account.boundingBox())?.y).toBe(before?.y);
        await card.click();
        await expect(page.getByText('Apresente este QR code na entrada do RU.')).toBeVisible();
    });

    test('sair com um arquivo ainda baixando leva para onde a pessoa pediu', async ({ page }) => {
        // o Firefox cancela o arquivo na hora, e o app se recarregava por cima da saída
        await login(page);
        const never = Promise.withResolvers<void>();
        const waiting = page.waitForRequest(/RestaurantAccount/);
        await page.route(/RestaurantAccount/, () => never.promise);
        await page.route('**/guias', async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 500));
            await route.continue();
        });
        await page.goto('/ru', { waitUntil: 'commit' });
        await ready(page);
        await waiting;
        await page.goto('/guias');
        await expect(page.getByRole('heading', { name: 'Guias' }).first()).toBeVisible();
        never.resolve();
    });
});
