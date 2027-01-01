import { type Page } from '@playwright/test';

import { addDays, nowInBrasilia } from '../src/lib/schedule';
import { resetAdmin, setupOwner } from './helpers/admin';
import { ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.beforeEach(resetAdmin);
test.afterAll(resetAdmin);

const short = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

async function openRestaurant(page: Page) {
    await page.goto('/api/admin');
    await page.getByRole('button', { name: 'Restaurante universitário' }).click();
    await expect(page.getByRole('heading', { name: 'Fechamentos' })).toBeVisible();
}

test('o painel muda horário, dias e fechamento do RU, e o app obedece já no servidor', async ({
    page,
    request
}) => {
    const today = nowInBrasilia().date;
    const tomorrow = addDays(today, 1);
    const later = addDays(today, 2);

    await page.goto('/api/admin');
    await setupOwner(page);
    await openRestaurant(page);

    // um horário impossível é recusado antes de ir ao servidor
    const end = page.getByLabel('Almoço: termina');
    await end.fill('10:00');
    await page.getByRole('button', { name: 'Salvar configuração' }).click();
    await expect(page.getByText('O fim precisa ser depois do começo: Almoço.')).toBeVisible();
    await end.fill('15:10');

    await page.getByRole('button', { name: 'Adicionar fechamento' }).click();
    await page.getByLabel('Fechamento 1: fechado até').fill(tomorrow);
    await page.getByLabel('Fechamento 1: motivo').fill('Recesso de teste.');
    const shown = page.getByRole('region', { name: 'Hoje e amanhã' });
    await expect(shown.getByRole('cell', { name: 'Fechado' })).toHaveCount(10);

    const farm = page.getByRole('group', { name: 'Fazenda Água Limpa, segunda a sexta' });
    await farm.getByRole('button', { name: 'Café da manhã' }).click();
    await farm.getByRole('button', { name: 'Almoço' }).click();
    await page.getByRole('button', { name: 'Salvar configuração' }).click();
    await expect(page.getByText('Restaurante salvo e registrado na auditoria.')).toBeVisible();

    // o que foi salvo volta do mesmo jeito
    await openRestaurant(page);
    await expect(end).toHaveValue('15:10');
    await expect(page.getByLabel('Fechamento 1: motivo')).toHaveValue('Recesso de teste.');
    await expect(farm.getByRole('button', { name: 'Almoço' })).toHaveAttribute(
        'aria-pressed',
        'false'
    );

    // antes de qualquer script: o horário novo e o fechamento já estão no HTML
    const html = await (await request.get(`/ru?date=${today}&meal=lunch&campus=Darcy`)).text();
    expect(html).toContain('15:10');
    expect(html).toContain('RU fechado');
    expect(html).not.toContain('wrapped_opens');

    await page.goto(`/ru?date=${today}&meal=lunch&campus=Darcy`);
    await ready(page);
    await expect(page.getByText('RU fechado')).toBeVisible();
    await expect(
        page.getByText(`Sem atendimento de ${short(today)} a ${short(tomorrow)}. Recesso de teste.`)
    ).toBeVisible();

    // fora do fechamento, o cardápio publicado aparece mesmo num dia desmarcado
    await page.goto(`/ru?date=${later}&meal=lunch&campus=Fazenda`);
    await ready(page);
    await expect(page.getByText('11:00–15:10')).toBeVisible();
    await expect(page.getByText('RU fechado')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Prato principal' })).toBeVisible();

    await page.goto('/?inicio=1');
    await ready(page);
    await expect(page.getByRole('region', { name: 'RU' })).toContainText('Recesso de teste.');

    // na auditoria, com nomes em português
    await page.goto('/api/admin');
    await page.getByRole('button', { name: 'Auditoria' }).click();
    await expect(
        page.getByRole('cell', { name: 'Restaurante universitário alterado' }).first()
    ).toBeVisible();
});
