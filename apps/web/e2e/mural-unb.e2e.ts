/* oxlint-disable eslint/no-await-in-loop -- Cada interação usa a mesma página e precisa terminar antes da próxima. */
import { expect, test } from '@playwright/test';

import { overflowingText } from './helpers/overflow';
import { ready } from './helpers/student';

for (const [width, height, theme] of [
    [320, 460, 'dark'],
    [390, 740, 'light'],
    [1440, 900, 'light']
] as const) {
    test(`mural, privacidade e cardápio em ${width}px no tema ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme: theme });
        await page.goto('/mais');
        await ready(page);
        await page.getByRole('link', { name: /Mural UnB/ }).click();
        await page.getByRole('button', { name: 'Portal da Transparência', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(/nova aba/).first()).toBeVisible();
        await dialog.getByText('Portal da Transparência (CGU)').click();
        await expect(dialog.getByRole('link', { name: 'Abrir página externa' })).toHaveAttribute(
            'target',
            '_blank'
        );
        await expect(dialog.getByRole('link', { name: 'Abrir página externa' })).toHaveAttribute(
            'href',
            /portaldatransparencia.gov.br/
        );
        await expect(dialog.getByText(/apenas abre o portal/)).toBeVisible();
        await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
        const search = page.getByRole('searchbox', { name: 'Buscar no Mural UnB' });
        const icon = search.locator('..').locator('svg');
        const [iconBox, searchBox] = await Promise.all([icon.boundingBox(), search.boundingBox()]);
        // a lupa fica dentro do campo, sem encostar no texto
        const padding = await search.evaluate((field) =>
            Number.parseFloat(getComputedStyle(field).paddingLeft)
        );
        expect(iconBox!.x).toBeGreaterThan(searchBox!.x);
        expect(iconBox!.x + iconBox!.width).toBeLessThan(searchBox!.x + padding);
        await search.fill('integralizacao');
        await expect(
            page.getByRole('button', { name: /^Currículo e integralização/ })
        ).toBeVisible();
        await expect(page.getByRole('button', { name: /Mapas dos campi/ })).toHaveCount(0);
        await search.fill('institucional conta');
        await expect(
            page.getByRole('button', { name: /^Conta e e-mail institucional/ })
        ).toBeVisible();
        await search.fill('');
        expect(await overflowingText(page)).toEqual([]);
        await page.goto('/privacidade');
        await ready(page);
        await page.getByRole('link', { name: 'Termos de serviço', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Termos de serviço' })).toBeInViewport();
        await expect(
            page.getByRole('heading', { name: 'Páginas e ferramentas externas' })
        ).toBeVisible();
        expect(await overflowingText(page)).toEqual([]);
        await page.goto('/ru');
        await ready(page);
        await expect(page.getByText(/Esta semana|Próxima semana/).first()).toBeVisible();
        const days = page.locator('[aria-label="Escolher dia"]').getByRole('button');
        await expect(days).toHaveCount(7);
        const day = days.first();
        await day.click();
        await expect(day).toHaveAttribute('aria-pressed', 'true');
        const picker = page.getByRole('combobox', { name: 'Campus do cardápio' });
        await expect(picker).toContainText('Campus:');
        for (const [label, campus] of [
            ['Gama', 'Gama'],
            ['Fazenda Água Limpa', 'Fazenda'],
            ['Darcy Ribeiro', null],
            ['Ceilândia', 'Ceilandia'],
            ['Planaltina', 'Planaltina']
        ] as const) {
            await picker.click();
            const list = page.getByRole('listbox');
            await expect(list.getByRole('option')).toHaveCount(5);
            await expect(async () => {
                const trigger = (await picker.boundingBox())!;
                const popup = (await list.boundingBox())!;
                expect(popup.y).toBeGreaterThanOrEqual(trigger.y + trigger.height - 1);
                expect(popup.x).toBeGreaterThanOrEqual(0);
                expect(popup.x + popup.width).toBeLessThanOrEqual(width);
            }).toPass();
            await page.getByRole('option', { name: label, exact: true }).click();
            await expect.poll(() => new URL(page.url()).searchParams.get('campus')).toBe(campus);
            await expect(picker).toContainText(label);
            await expect(day).toHaveAttribute('aria-pressed', 'true');
        }
        await picker.press('Enter');
        await expect(page.getByRole('listbox')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(picker).toBeFocused();
        expect(await overflowingText(page)).toEqual([]);
    });
}

test('os 81 cartões abrem detalhes e mostram seus destinos sem sair do Mural', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 460 });
    await page.goto('/mural-unb');
    await ready(page);
    const cards = page
        .getByRole('main')
        .getByRole('button')
        .filter({ has: page.locator('svg') })
        // só os cartões: ficam de fora os filtros e os botões de fixar
        .and(page.locator('[aria-describedby^="mural-description-"]'));
    await expect(cards).toHaveCount(81);
    await expect(cards.first()).toContainText('Calendário da graduação');
    const colors = await cards
        .locator('span > span:has(> svg)')
        .evaluateAll((icons) => icons.map((icon) => getComputedStyle(icon).color));
    expect(new Set(colors).size).toBeGreaterThanOrEqual(12);
    const destinations = new Set<string>();
    for (const card of await cards.all()) {
        const isChannels = (await card.textContent())?.includes('Canais oficiais da UnB');
        await card.click();
        const dialog = page.getByRole('dialog');
        if (isChannels) {
            await expect(dialog.getByRole('link', { name: 'Abrir canal' })).toHaveCount(28);
            await expect(
                dialog.getByRole('link', { name: 'Fonte oficial' }).first()
            ).toHaveAttribute('href', /noticias\.unb\.br/);
            const last = dialog.getByRole('link', { name: 'Fonte oficial' }).last();
            await last.scrollIntoViewIfNeeded();
            await expect(last).toBeInViewport();
        } else {
            const radios = dialog.getByRole('radio');
            const radioCount = await radios.count();
            if (radioCount > 1) {
                await expect(
                    dialog.getByRole('button', { name: /Abrir página externa/ })
                ).toBeDisabled();
                for (let idx = 0; idx < radioCount; idx += 1) {
                    await radios.nth(idx).locator('xpath=ancestor::label').click();
                    const link = dialog.getByRole('link', { name: 'Abrir página externa' });
                    await expect(link).toHaveAttribute('href', /^https:\/\//);
                    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
                    destinations.add((await link.getAttribute('href'))!);
                }
            } else {
                const link = dialog.getByRole('link', { name: 'Abrir página externa' });
                await expect(link).toHaveAttribute('href', /^https:\/\//);
                await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
                destinations.add((await link.getAttribute('href'))!);
            }
        }
        expect(await overflowingText(page, '[role="dialog"]')).toEqual([]);
        await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
    }
    expect(destinations.size).toBeGreaterThanOrEqual(105);
});
