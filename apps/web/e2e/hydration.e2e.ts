import { expect, test } from '@playwright/test';

import { login, ready } from './helpers/student';

const SCREENS = [
    '/',
    '/turmas',
    '/calendario',
    '/ru',
    '/buscar',
    '/mais',
    '/perfil',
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
    '/suporte',
    '/privacidade'
];

test('nenhuma tela quebra ao ser montada no servidor', async ({ page }) => {
    test.setTimeout(180_000);
    const broken: string[] = [];
    page.on('pageerror', (error) => broken.push(`${page.url()}: ${error.message}`));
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
    page.on('pageerror', (error) => {
        if (/hydrat/i.test(error.message)) mismatches.push(`${page.url()}: ${error.message}`);
    });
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
    }
    expect(mismatches).toEqual([]);
});
