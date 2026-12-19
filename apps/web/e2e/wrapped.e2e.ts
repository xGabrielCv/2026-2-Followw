import { expect, test } from '@playwright/test';

import { setupOwner } from './helpers/admin';
import { login, ready } from './helpers/student';

test('abre o Wrapped no aparelho sem consultar colegas quando a opção está desligada', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/api/admin');
    await setupOwner(page);
    const headers = { 'X-Admin-Request': '1' };
    expect(
        (
            await page.request.put('/api/admin/api/app-entry/wrapped', {
                headers,
                data: { wrapped_period: '2026', wrapped_opens: 'auto', wrapped_closes: 'auto' }
            })
        ).ok()
    ).toBe(true);
    expect(
        (
            await page.request.put('/api/admin/api/flags/wrapped_classmates', {
                headers,
                data: { enabled: false }
            })
        ).ok()
    ).toBe(true);

    const requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    await login(page);
    await page.goto('/wrapped?periodo=2099');
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('link', { name: 'Ver meu Wrapped 2026' }).click();
    await expect(page).toHaveURL(/\/wrapped$/);
    await ready(page);
    await expect(page.getByRole('feed', { name: 'Followw Wrapped' })).toBeVisible({
        timeout: 20000
    });
    expect(requests.some((path) => path.endsWith('/frequency'))).toBe(true);
    expect(requests.some((path) => path.endsWith('/members') || path === '/imagem')).toBe(false);
});
