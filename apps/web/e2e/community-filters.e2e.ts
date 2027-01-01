import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test('os filtros da comunidade ficam recolhidos, mas dizem o que está ligado', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await login(page);
    await page.goto('/comunidade');
    await ready(page);

    const more = page.getByText('Mais filtros');
    const order = page.getByRole('group', { name: 'Ordem' });
    await expect(page.getByRole('group', { name: 'Tipo' })).toBeVisible();
    await expect(order).not.toBeVisible();

    await more.click();
    await expect(order).toBeVisible();
    await order.getByRole('button', { name: 'Sem resposta' }).click();
    await expect(page).toHaveURL(/order=unanswered/);
    await page
        .getByRole('group', { name: 'Campus' })
        .getByRole('button', { name: 'Todos os campi' })
        .click();

    // recolhido de novo, o resumo ainda mostra o filtro que está valendo
    await more.click();
    await expect(order).not.toBeVisible();
    await expect(page.locator('summary', { hasText: 'Mais filtros' })).toContainText(
        'Sem resposta'
    );
    expect(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
        )
    ).toBe(true);
});
