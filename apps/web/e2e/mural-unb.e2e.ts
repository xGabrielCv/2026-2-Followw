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
        await page.getByRole('button', { name: /Portal da Transparência/ }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(/nova aba/)).toBeVisible();
        await expect(dialog.getByRole('link', { name: 'Abrir página externa' })).toHaveAttribute(
            'target',
            '_blank'
        );
        await expect(dialog.getByRole('link', { name: 'Abrir página externa' })).toHaveAttribute(
            'href',
            /portaldatransparencia.gov.br/
        );
        await expect(dialog.getByText(/não coleta, importa ou exibe/)).toBeVisible();
        await dialog.getByRole('button', { name: 'Voltar', exact: true }).click();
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
        await page.getByRole('combobox', { name: 'Campus do cardápio' }).click();
        await page.getByRole('option', { name: 'Gama', exact: true }).click();
        await expect(page).toHaveURL(/campus=Gama/);
        expect(await overflowingText(page)).toEqual([]);
    });
}
