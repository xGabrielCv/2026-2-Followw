import { fileURLToPath } from 'node:url';

import { onPageError } from './helpers/engine';
import { login } from './helpers/student';
import { expect, test } from './helpers/test';

const artifacts =
    process.env.FOLLOWW_E2E_ARTIFACTS ??
    fileURLToPath(new URL('../../../.local/e2e-artifacts/', import.meta.url));

test('planejamento de formatura: menu com dezoito opções e cada uma abre com dados do curso', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(page, (message) => failures.push(message));
    await login(page);
    const documents = page.getByText('Histórico acadêmico', { exact: true });
    const preference = page.getByRole('button', { name: /Prévia preliminar do Anuário DPO/ });
    const sharing = page.getByText('Compartilhar índices das minhas turmas', { exact: true });
    const verticalPosition = async (locator: typeof documents) =>
        locator.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
    expect(await verticalPosition(documents)).toBeLessThan(await verticalPosition(preference));
    expect(await verticalPosition(preference)).toBeLessThan(await verticalPosition(sharing));
    await preference.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.goto('/mais');
    // todos os cartões do Mais têm a mesma altura, em todas as seções
    const heights = await page
        .locator('nav[aria-label] > a, nav[aria-label] > button')
        .evaluateAll((cards) =>
            cards.map((card) => Math.round(card.getBoundingClientRect().height))
        );
    expect(heights.length).toBeGreaterThan(10);
    expect(new Set(heights).size).toBe(1);
    await page.screenshot({ path: `${artifacts}/mais-cartoes.png`, fullPage: true });
    await page.getByRole('link', { name: /Planejamento de formatura/ }).click();
    await expect(page).toHaveURL(/\/formatura$/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Voltar' })).toBeVisible();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    const backToHub = async () => {
        await page.goBack();
        await expect(page).toHaveURL(/\/formatura$/);
        // Navegando de volta das sub-opções, o pop-up não deve reabrir.
        await expect(page.getByRole('dialog')).not.toBeVisible();
    };
    await expect(page.locator('a[href^="/formatura/"]')).toHaveCount(18);
    const hubHeights = await page
        .locator('a[href^="/formatura/"]')
        .evaluateAll((links) =>
            links.map((link) => Math.round(link.getBoundingClientRect().height))
        );
    expect(new Set(hubHeights).size).toBe(1);
    await page.screenshot({ path: `${artifacts}/formatura-menu.png`, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `${artifacts}/formatura-menu-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.getByRole('link', { name: /Previsão de formatura/ }).click();
    await expect(page.getByRole('complementary', { name: 'Aviso de estimativa' })).toBeVisible();
    await expect(page.getByText('Estimativa por regras')).toBeVisible({ timeout: 20000 });
    await expect(async () => {
        await page.getByRole('button', { name: 'Leve (4 matérias)' }).click();
        await expect(page.getByRole('button', { name: 'Leve (4 matérias)' })).toHaveAttribute(
            'aria-pressed',
            'true',
            { timeout: 1000 }
        );
    }).toPass();
    await expect(page.getByRole('list', { name: 'Semestres do plano' })).toBeVisible();
    await expect(async () => {
        await page.getByRole('button', { name: 'Personalizado' }).click();
        await expect(page.getByLabel('Matérias por semestre')).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.getByLabel('Matérias por semestre').selectOption('3');
    await expect(page.getByText('Por semestre', { exact: true })).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-previsao.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /Trajetória mais curta/ }).click();
    await expect(page.getByText('Previsão de formatura').first()).toBeVisible({ timeout: 20000 });
    await page.getByLabel('Máximo por semestre').selectOption('300');
    await expect(page.getByText('Previsão de formatura').first()).toBeVisible();
    // simula reprovar em uma matéria e vê o efeito na formatura
    await page.getByText('E se eu reprovar em alguma matéria?').click();
    const add = page.getByLabel('Adicionar matéria que posso reprovar');
    await add.selectOption({ index: 1 });
    await expect(page.getByText(/1 simulada/)).toBeVisible();
    await expect(page.getByText(/Reprovando/).first()).toBeVisible();

    await backToHub();
    await page.getByRole('link', { name: /O que falta para formar/ }).click();
    await expect(page.getByText(/Obrigatórias pendentes/)).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Atrasadas' }).click();
    await page.getByLabel('Buscar matéria pendente').fill('zzzz');
    await expect(page.getByText('Nenhuma obrigatória encontrada com esse filtro.')).toBeVisible();

    await backToHub();
    await page.getByRole('link', { name: /Matérias que mais atrasam/ }).click();
    await expect(
        page.getByText(/cadeia de pré-requisitos|Nenhuma matéria pendente/).first()
    ).toBeVisible({
        timeout: 20000
    });
    await page.getByLabel('Ordenar por').selectOption('libera');
    await page.getByLabel('Só as que já posso cursar agora').check();

    await backToHub();
    await page.getByRole('link', { name: /Assistente do fluxo/ }).click();
    await expect(page.getByText(/sem enviar nada para fora/)).toBeVisible({ timeout: 20000 });
    await page.getByLabel('Matéria', { exact: true }).selectOption({ index: 1 });
    await expect(page.getByText(/pode cursar|ainda faltam|já concluiu/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Quanto do fluxo já concluí?' }).click();
    await expect(page.getByText(/Você concluiu/)).toBeVisible();
    await page.getByRole('button', { name: 'O que pegar no próximo semestre?' }).click();
    await expect(page.getByText(/Grade ideal para/)).toBeVisible();
    await page.getByRole('button', { name: 'O que posso cursar agora?' }).click();
    await expect(page.getByText('Você já cumpre os pré-requisitos de:')).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-assistente.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /Quero formar em/ }).click();
    await expect(page.getByText(/matérias? por semestre|não dá/).first()).toBeVisible({
        timeout: 20000
    });

    await backToHub();
    await page.getByRole('link', { name: /Meu progresso/ }).click();
    await expect(page.getByRole('button', { name: /Obrigatórias/ })).toBeVisible({
        timeout: 20000
    });
    await expect(page.getByRole('button', { name: /Optativas/ })).toBeVisible();
    await page.getByRole('button', { name: /Optativas/ }).click();
    // o aluno do exemplo não tem as horas no SIGAA: a tela diz de onde tirou as que mostra
    await expect(page.getByText(/estimadas pela matriz e pelo seu histórico/)).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-progresso.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /O que liberam as em curso/ }).click();
    await expect(page.getByText(/Supondo aprovação/)).toBeVisible({ timeout: 20000 });

    await backToHub();
    await page.getByRole('link', { name: /E se eu reprovar/ }).click();
    await expect(page.getByText(/Marque as matérias em que você teme/)).toBeVisible({
        timeout: 20000
    });
    await expect(async () => {
        await page.getByRole('checkbox').first().check({ timeout: 1000 });
        await expect(page.getByText(/Reprovando, com/)).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.getByRole('button', { name: '+1 matéria (6)' }).click();
    await expect(page.getByText(/Reprovando, com 6 matérias por semestre/)).toBeVisible();
    await expect(page.getByRole('table', { name: /sem e com reprovação/ })).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-reprovar.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /Optativas e complementares/ }).click();
    await expect(page.getByLabel('Buscar optativa')).toBeVisible({ timeout: 20000 });
    await page.getByText('Filtros avançados').click();
    await page.getByLabel('Carga horária').selectOption('ate30');
    await page.getByRole('button', { name: 'Complementares' }).click();
    await expect(page.getByText(/resultados?$/).first()).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-optativas.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /Meu ritmo/ }).click();
    await expect(page.getByText(/ritmo|aprovações/).first()).toBeVisible({ timeout: 20000 });

    await backToHub();
    await page.getByRole('link', { name: /Plano das horas livres/ }).click();
    await expect(page.getByLabel('Semestres até a formatura')).toBeVisible({ timeout: 20000 });

    await backToHub();
    await page.getByRole('link', { name: /Comparar com a minha turma/ }).click();
    await expect(page.getByText('Você e o fluxo do curso')).toBeVisible({ timeout: 20000 });
    await expect(
        page.getByText('Desempenho nas matérias').or(page.getByText('Seu desempenho nas matérias'))
    ).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-turma.png`, fullPage: true });

    await backToHub();
    await page.getByRole('link', { name: /Meu curso em números/ }).click();
    await expect(
        page.getByText(/Números públicos do Anuário|ainda não publicou|não fecham/)
    ).toBeVisible({
        timeout: 20000
    });

    await backToHub();
    await page.getByRole('link', { name: /Prazo máximo do curso/ }).click();
    await expect(
        page.getByText('Semestres desde a entrada').or(page.getByText(/não traz prazo máximo/))
    ).toBeVisible({ timeout: 20000 });
    await expect(
        page.getByText(/Tudo é calculado neste aparelho|não traz prazo máximo/)
    ).toBeVisible();

    await backToHub();
    await page.getByRole('link', { name: /Mapa de calor do fluxo/ }).click();
    await expect(page.getByText(/Toque num período/)).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Horas' }).click();
    await page.getByRole('button', { name: 'Só com pendências' }).click();
    await page.locator('details > summary').first().click();
    await expect(
        page.getByText(/pode cursar agora|falta pré-requisito|feita|cursando/).first()
    ).toBeVisible();

    await backToHub();
    await page.getByRole('link', { name: /Checklist de formatura/ }).click();
    const first = page.getByRole('checkbox').first();
    await first.check();
    await expect(page.getByText(/^\d+\/16$/)).toBeVisible();
    await page.screenshot({ path: `${artifacts}/formatura-checklist.png`, fullPage: true });
    await page.reload();
    await expect(page.getByRole('checkbox').first()).toBeChecked();
    expect(failures).toEqual([]);
});

test('simulador de faltas e trancamento: mostra o impacto no IRA e na formatura', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(page, (message) => failures.push(message));
    await login(page);
    await page.goto('/faltas');
    await page.getByRole('button', { name: 'Trancamento', exact: true }).click();
    const options = page.getByRole('checkbox');
    await expect(options.first()).toBeVisible({ timeout: 20000 });
    await options.first().check();
    await expect(page.getByText('O que acontece com o seu IRA')).toBeVisible();
    await expect(page.getByText('Impacto na formatura')).toBeVisible();
    await expect(page.getByText(/Se você trancar|Ainda não há menções/).first()).toBeVisible();
    await page.getByText('Regras do trancamento na UnB').click();
    await expect(page.getByText(/antes de passar de 50%/)).toBeVisible();
    await page.screenshot({ path: `${artifacts}/trancamento.png`, fullPage: true });
    expect(failures).toEqual([]);
});

test('estatísticas comparadas: aba "Quem entrou comigo" compara com o fluxo e o curso', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(page, (message) => failures.push(message));
    await login(page);
    await page.goto('/estatisticas');
    await page.getByRole('button', { name: 'Quem entrou comigo' }).click();
    await expect(page.getByText('Você e o fluxo do curso')).toBeVisible({ timeout: 20000 });
    await page.screenshot({ path: `${artifacts}/estatisticas-turma.png`, fullPage: true });
    expect(failures).toEqual([]);
});

test('mapa de equivalências: cruza o histórico com o cadastro público no aparelho', async ({
    browser
}) => {
    const failures: string[] = [];
    const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    onPageError(page, (message) => failures.push(message));
    await login(page);
    await page.goto('/mais');
    await page.getByRole('link', { name: /Mapa de equivalências/ }).click();
    await expect(page.getByText('Cursos que aproveitam')).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Por matéria' }).click();
    await expect(page.getByLabel('Buscar matéria')).toBeVisible();
    await page.getByRole('button', { name: 'No meu curso' }).click();
    await expect(page.getByText(/Matérias pendentes do seu fluxo/)).toBeVisible();
    await page.getByLabel('Quais equivalências contar').selectOption('1');
    await page.screenshot({ path: `${artifacts}/equivalencias.png`, fullPage: true });
    expect(failures).toEqual([]);
});
