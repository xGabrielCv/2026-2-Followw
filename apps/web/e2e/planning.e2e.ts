/* oxlint-disable no-await-in-loop -- a mesma página percorre matérias e larguras em sequência */
import { readFile } from 'node:fs/promises';

import { overflowingText } from './helpers/overflow';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test('planejamento inclui optativa, respeita carga e restaura preferências locais', async ({
    page
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page);
    await page.goto('/cursos/1/estatisticas');
    await ready(page);
    await expect(page.getByText('Planejar a formatura', { exact: true })).toBeVisible();
    await page.getByText('Incluir optativas e componentes complementares', { exact: true }).click();
    await page.getByRole('checkbox', { name: /FGA0001/ }).check();
    await page.getByLabel('Matérias por semestre', { exact: true }).selectOption('4');
    // tecla por tecla: "1" e "12" ainda não cabem no mínimo de 30h
    await page.getByLabel('Horas por semestre', { exact: true }).click();
    await page.keyboard.type('120');
    await expect(page.getByRole('list', { name: 'Semestres simulados' })).toContainText('FGA0001');
    const simulated = page.getByRole('list', { name: 'Semestres simulados' });
    // só o texto de horas de cada semestre (o rótulo "2027.1" fica colado nele no textContent)
    const hours = await simulated
        .locator(':scope > li > div > span:nth-child(2)')
        .allTextContents();
    expect(hours.length).toBeGreaterThan(0);
    expect(hours.every((text) => Number.parseInt(text, 10) <= 120)).toBe(true);
    await page.reload();
    await ready(page);
    await expect(page.getByLabel('Matérias por semestre', { exact: true })).toHaveValue('4');
    await expect(page.getByLabel('Horas por semestre', { exact: true })).toHaveValue('120');
    await page.getByText('Incluir optativas e componentes complementares', { exact: true }).click();
    await expect(page.getByRole('checkbox', { name: /FGA0001/ })).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
    );
});

test('o planejador do curso e a previsão de formatura dão a mesma data', async ({ page }) => {
    await login(page);
    await page.goto('/formatura/previsao');
    await ready(page);
    const notice = page.getByRole('button', { name: 'Continuar', exact: true });
    if (await notice.isVisible()) await notice.click();
    const main = page.getByRole('main');
    await expect(main).toContainText('de optativas');
    const date = (await main.innerText()).match(/Previsão de formatura\s+(20\d\d\.[12])/)?.[1];
    expect(date).toBeTruthy();
    await page.goto('/cursos/1/estatisticas');
    await ready(page);
    // o SIGAA simulado não informa as horas: as duas telas estimam pela mesma matriz
    await expect(page.getByText(/estimadas pela matriz e pelo seu histórico/)).toBeVisible();
    await expect(page.locator('div:has(> span:text-is("Normal (5 matérias)"))')).toContainText(
        `até ${date}`
    );
});

test('simulador permite prévia e exige pré-requisitos apenas quando solicitado', async ({
    page
}) => {
    await login(page);
    await page.goto('/buscar?q=MAT0025&semester=2027.1');
    await ready(page);
    await page.getByRole('button', { name: /^MAT0025 / }).click();
    await page
        .getByRole('button', { name: 'Adicionar à grade: MAT0025, turma 01', exact: true })
        .click();
    await page.goto('/buscar?q=FGA0158&semester=2027.1');
    await ready(page);
    await page.getByRole('button', { name: /^FGA0158 / }).click();
    await page
        .getByRole('button', { name: 'Adicionar à grade: FGA0158, turma 01', exact: true })
        .click();
    await page.goto('/simulador');
    await ready(page);
    await page.setViewportSize({ width: 320, height: 740 });
    const selector = page.getByRole('group', { name: 'Grades', exact: true });
    const firstGrade = selector.getByRole('button', { name: /Grade 1/ }).first();
    await expect(firstGrade).toBeVisible();
    expect(
        await firstGrade.evaluate((button) => {
            const group = button.closest('fieldset')!.getBoundingClientRect();
            const box = button.getBoundingClientRect();
            return Math.min(box.left - group.left, box.top - group.top, group.bottom - box.bottom);
        })
    ).toBeGreaterThanOrEqual(3);
    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar PDF' }).click();
    const download = await downloadReady;
    expect(download.suggestedFilename()).toBe('minha-grade-followw-2027.1.pdf');
    expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe('%PDF-');
    await page.getByRole('button', { name: 'Sugerir grades', exact: true }).click();
    await expect(page.getByText('Opção 1', { exact: true })).toBeVisible();
    await expect(page.getByText(/Confira os pré-requisitos no SIGAA/)).toBeVisible();
    await page.getByRole('checkbox', { name: /Exigir requisitos confirmados/ }).check();
    await page.getByRole('button', { name: 'Sugerir grades', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('pré-requisitos');
    await page.goto('/cursos/1');
    await ready(page);
    await page.getByRole('button', { name: /^FGA0146,/ }).click();
    await page.getByRole('button', { name: 'Marcar como concluída', exact: true }).click();
    await expect(
        page.getByRole('button', { name: 'Desmarcar conclusão manual', exact: true })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/simulador');
    await ready(page);
    await page.getByRole('checkbox', { name: /Exigir requisitos confirmados/ }).check();
    const workers: string[] = [];
    page.on('worker', (worker) => workers.push(worker.url()));
    // internet lenta: baixar o programa da conta demora mais que o limite da própria conta
    await page.route(/schedule-optimizer\.worker/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        await route.continue();
    });
    await page.getByRole('button', { name: 'Sugerir grades', exact: true }).click();
    await expect(page.getByText('Opção 1', { exact: true })).toBeVisible({ timeout: 15_000 });
    expect(workers.some((url) => url.includes('schedule-optimizer.worker'))).toBe(true);
    await page.getByRole('button', { name: 'Usar esta grade', exact: true }).first().click();
    await expect(page.getByText('Opção 1', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
    );
});

test('simulador contém nomes extensos e opções no celular, modo forçado e desktop', async ({
    page
}) => {
    await login(page);
    for (const code of ['MAT0025', 'FGA0158']) {
        await page.goto(`/buscar?q=${code}&semester=2027.1`);
        await ready(page);
        await page.getByRole('button', { name: new RegExp(`^${code} `) }).click();
        await page
            .getByRole('button', { name: `Adicionar à grade: ${code}, turma 01`, exact: true })
            .click();
    }
    await page.goto('/simulador');
    await ready(page);
    const section = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Sugerir grades', exact: true }) });
    await section.getByRole('button', { name: 'Sugerir grades', exact: true }).click();
    await expect(page.getByText('Opção 1', { exact: true })).toBeVisible();
    // Dado de teste extremo, sem alterar o catálogo ou o armazenamento do aluno.
    await section
        .locator('label .font-medium')
        .first()
        .evaluate((element) => {
            element.textContent =
                'ENGENHARIA DE PRODUTO DE SOFTWARE ' + 'NomeSemEspaços'.repeat(20);
        });
    await page.setViewportSize({ width: 320, height: 900 });
    const noWrap = await page.addStyleTag({ content: 'body { overflow-wrap: normal; }' });
    expect((await overflowingText(page, 'section:has(h2):has(fieldset)')).length).toBeGreaterThan(
        0
    );
    await noWrap.evaluate((element) => element.parentNode?.removeChild(element));
    for (const [width, forced] of [
        [320, false],
        [390, false],
        [1440, true],
        [1440, false]
    ] as const) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((mobile) => {
            if (mobile) document.documentElement.dataset.layout = 'mobile';
            else delete document.documentElement.dataset.layout;
        }, forced);
        expect(await overflowingText(page, 'section:has(h2):has(fieldset)')).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
            true
        );
        await page.screenshot({
            path: `../../.local/e2e-artifacts/p021-planner-${width}-${forced}.png`,
            fullPage: true
        });
    }
});
