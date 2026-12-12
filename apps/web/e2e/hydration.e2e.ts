import { expect, test } from '@playwright/test';

import { login, ready } from './helpers/student';

test('reabrir telas com dados salvos no navegador não refaz a página', async ({ page }) => {
    const mismatches: string[] = [];
    page.on('pageerror', (error) => {
        if (/hydrat/i.test(error.message)) mismatches.push(`${page.url()}: ${error.message}`);
    });
    await login(page);
    // a primeira visita grava o cache; a segunda abre com ele já no navegador
    // em sequência de propósito: cada abertura depende do cache deixado pela anterior
    // oxlint-disable no-await-in-loop
    for (const path of ['/', '/grupos', '/', '/grupos']) {
        await page.goto(path);
        await ready(page);
        await page.waitForLoadState('networkidle');
    }
    expect(mismatches).toEqual([]);
});
