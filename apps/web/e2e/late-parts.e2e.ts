import { onPageError } from './helpers/engine';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.skip(process.env.FOLLOWW_E2E_PRODUCTION !== '1', 'os arquivos só são separados no build');

// o arquivo nunca chega: o app recarrega uma vez, para o caso de uma versão nova, e segue sem ele
const PARTS = [
    { path: '/', file: 'WrappedHomeCard', stays: 'Hoje', notice: false },
    { path: '/', file: 'RecapHomeCard', stays: 'Hoje', notice: false },
    { path: '/', file: 'LatestNewsSection', stays: 'Hoje', notice: true },
    { path: '/ru', file: 'RestaurantAccount', stays: 'Cardápio', notice: true },
    { path: '/perfil?conta=aparencia', file: 'AccountWindow', stays: 'Perfil', notice: true },
    { path: '/wrapped', file: 'motion-features', stays: undefined, notice: true }
];

for (const { path, file, stays, notice } of PARTS)
    test(`${file} não baixa e a página continua: ${path}`, async ({
        page: signedIn,
        context: session,
        browser,
        baseURL
    }) => {
        await login(signedIn);
        // num navegador que ainda não baixou nada: o de cima já tem os arquivos guardados
        const context = await browser.newContext({
            baseURL,
            viewport: { width: 390, height: 844 },
            serviceWorkers: 'block',
            storageState: await session.storageState()
        });
        const page = await context.newPage();
        const errors: string[] = [];
        onPageError(page, (message) => errors.push(message));
        // conta as aberturas, não os pedidos: o WebKit lembra da falha e não pede o arquivo de novo
        let opened = 0;
        page.on('domcontentloaded', () => opened++);
        await context.route(new RegExp(`/assets/${file}-.*\\.js`), (route) => route.abort());
        await page.goto(path);
        await expect.poll(() => opened, { timeout: 15_000 }).toBe(2);
        await ready(page);
        if (notice)
            await expect(page.getByText(/não terminou de baixar/)).toBeVisible({ timeout: 10_000 });
        if (stays)
            await expect(
                page.getByRole('heading', { name: stays, exact: true, includeHidden: true })
            ).toBeVisible();
        await expect(page.getByText('Erro inesperado')).toHaveCount(0);
        expect(errors).toEqual([]);
        await context.close();
    });
