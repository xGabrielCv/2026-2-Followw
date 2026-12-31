import { expect, test } from '@playwright/test';

import { onPageError } from './helpers/engine';
import { ready } from './helpers/student';

// boletins inventados; médias e desvios são os publicados para o Subprograma 2023–2025
const REPORTS = [
    ['6,250', '41,300', '7,500'],
    ['5,100', '38,777', '8,125'],
    ['4,900', '44,010', '8,400']
] as const;

test('simulador do PAS: soma as três etapas pelo edital, guarda no aparelho e respeita os limites', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(page, (message) => failures.push(message));
    await page.goto('/simulador-pas');
    await ready(page);
    const main = page.locator('main');

    await page.getByRole('tab', { name: '2. Boletim oficial' }).click();
    // oxlint-disable no-await-in-loop -- uma etapa de cada vez, no mesmo formulário
    for (const [index, [ebp1, ebp2, essay]] of REPORTS.entries()) {
        await page.getByRole('button', { name: `PAS ${index + 1}`, exact: true }).click();
        await page.getByLabel('EBP1', { exact: true }).fill(ebp1);
        await page.getByLabel('EBP2', { exact: true }).fill(ebp2);
        await page.getByLabel('NR', { exact: true }).fill(essay);
    }
    // oxlint-enable no-await-in-loop
    // AF = AP1 + 2 × AP2 + 3 × AP3 = 10,502 + 2 × 6,287 + 3 × 9,001
    await expect(main.getByText('10,502', { exact: true }).first()).toBeVisible();
    await expect(main.getByText('6,287', { exact: true }).first()).toBeVisible();
    await expect(main.getByText('9,001', { exact: true }).first()).toBeVisible();
    await expect(main.getByText('50,079', { exact: true }).first()).toBeVisible();
    await page.reload();
    await ready(page);
    await expect(main.getByText('50,079', { exact: true }).first()).toBeVisible();

    // a 3ª etapa volta a faltar: a meta aparece com a redação que ainda evita a eliminação
    await page.getByRole('tab', { name: '2. Boletim oficial' }).click();
    await page.getByRole('button', { name: 'PAS 3', exact: true }).click();
    await page.getByLabel('Situação boletim PAS 3').selectOption('nao_realizada');
    await page.getByRole('tab', { name: '4. Quanto preciso tirar?' }).click();
    await page.getByLabel('Referência da nota de corte').selectOption('custom');
    await page.getByLabel('Argumento Final desejado (AF)').fill('60');
    // (60 − 10,502 − 2 × 6,287) ÷ 3
    await expect(main.getByText('12,308 por etapa')).toBeVisible();
    await expect(main.getByText(/itens A líquidos/)).toHaveCount(0);

    // por questões: o X sai do total de itens e a discursiva para em 3 × X por item
    await page.getByRole('tab', { name: '3. Por questões' }).click();
    await page.getByRole('button', { name: 'PAS 1', exact: true }).click();
    const more = page.getByRole('button', { name: /Configurar Tipo B/ });
    if (await more.count()) await more.first().click();
    const written = page.getByLabel('Pts Discursiva (ND)').last();
    await page.getByLabel('Total', { exact: true }).first().fill('10');
    await page.getByLabel('Certas', { exact: true }).first().fill('6');
    await page.getByLabel('Erradas', { exact: true }).first().fill('2');
    await page.getByLabel('Branco', { exact: true }).first().fill('2');
    await page.getByLabel('Total', { exact: true }).nth(3).fill('100');
    await page.getByLabel('Certas', { exact: true }).nth(3).fill('60');
    // o tipo B não tem erradas: a 3ª é a do tipo A da Parte 2
    await page.getByLabel('Erradas', { exact: true }).nth(2).fill('10');
    await page.getByLabel('Branco', { exact: true }).nth(3).fill('30');
    await page.getByLabel('Itens Tipo D (qtd)').last().fill('2');
    await written.fill('50');
    // X = 100 ÷ (10 + 100 + 3 × 2)
    await expect(main.getByText('X da prova = 0,862')).toBeVisible();
    await expect(main.getByText(/no máximo 3 × X por item: 5,172/).first()).toBeVisible();
    await written.fill('4');
    await expect(main.getByText(/Tipo D vale no máximo/)).toHaveCount(0);
    expect(failures).toEqual([]);
});
