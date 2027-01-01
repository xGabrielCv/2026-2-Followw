import { resetAdmin, setupOwner } from './helpers/admin';
import { isEngineNoise, onPageError } from './helpers/engine';
import { expect, test } from './helpers/test';

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('toda página do painel abre sem erro, sem vazar da tela e com nome em cada campo', async ({
    page
}) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    let view = '';
    onPageError(page, (message) => problems.push(`${view}: ${message}`));
    page.on('console', (entry) => {
        if (entry.type() === 'error' && !isEngineNoise(entry.text()))
            problems.push(`${view}: ${entry.text().slice(0, 300)}`);
    });
    await page.goto('/api/admin');
    await setupOwner(page);

    for (const viewport of [
        { width: 1280, height: 860 },
        { width: 360, height: 740 }
    ]) {
        // oxlint-disable no-await-in-loop -- uma página de cada vez, para saber de quem é o problema
        await page.setViewportSize(viewport);
        await page.goto('/api/admin');
        await expect(page.locator('#app')).toHaveClass('ready');
        const views = await page
            .locator('nav [data-view]:not([hidden])')
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-view')!));
        expect(views.length).toBeGreaterThan(25);
        const header = new Set<number>();
        for (view of views) {
            // no celular as seções ficam recolhidas; o clique direto vale nos dois tamanhos
            await page.locator(`nav [data-view="${view}"]`).dispatchEvent('click');
            // o painel só marca a página depois de receber os dados e desenhar tudo
            await expect(page.locator('#main')).toHaveAttribute('data-view', view);
            await expect(page.locator('#main')).not.toContainText('Carregando');
            const found = await page.evaluate(() => {
                const main = document.querySelector<HTMLElement>('#main')!;
                const unnamed = [...main.querySelectorAll<HTMLElement>('input, select, textarea')]
                    .filter((field) => field.getClientRects().length > 0)
                    .filter(
                        (field) =>
                            !field.closest('label') &&
                            !field.ariaLabel &&
                            !field.hasAttribute('aria-labelledby') &&
                            !(field.id && document.querySelector(`label[for="${field.id}"]`))
                    )
                    .map((field) => `campo sem nome: ${field.outerHTML.slice(0, 120)}`);
                // o leitor de tela lê o nome: "forum" ou "calendar_file" não diz nada a quem usa
                const internal = [...main.querySelectorAll<HTMLElement>('[aria-label]')]
                    .filter((field) => /^[a-z]+(?:_[a-z0-9]+)*$/.test(field.ariaLabel!))
                    .map((field) => `nome interno: ${field.ariaLabel}`);
                const text = main.innerText;
                const raw = text.match(/.{0,40}(?:undefined|\[object|NaN).{0,30}/)?.[0];
                const extra = document.documentElement.scrollWidth - innerWidth;
                return [
                    ...unnamed,
                    ...internal,
                    ...(raw ? [`texto quebrado: ${raw}`] : []),
                    ...(extra > 0 ? [`vaza ${extra} px`] : [])
                ];
            });
            problems.push(...found.map((problem) => `${view} em ${viewport.width}px: ${problem}`));
            const menu = page.getByRole('navigation', { name: 'Seções', exact: true });
            header.add((await menu.boundingBox())!.height);
        }
        // uma página curta não pode esticar o cabeçalho do celular
        expect([...header], `cabeçalho em ${viewport.width}px`).toHaveLength(1);
        // oxlint-enable no-await-in-loop
    }
    expect(problems).toEqual([]);

    // a busca leva até a opção, mesmo numa aba que só é montada quando se abre
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/api/admin#search');
    await page.getByLabel('Palavras a buscar').fill('intervalo entre leituras');
    await page.locator('.search-hit').first().click();
    await expect(page.locator('#main')).toHaveAttribute('data-view', 'seatmonitor');
    await expect(page.getByLabel('Intervalo entre leituras (minutos)')).toBeInViewport();
});
