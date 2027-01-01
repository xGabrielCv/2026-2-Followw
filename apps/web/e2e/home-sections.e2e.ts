import { type Page } from '@playwright/test';

import { resetAdmin, setupOwner } from './helpers/admin';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.beforeEach(resetAdmin);
test.afterAll(resetAdmin);

async function openEntry(page: Page) {
    await page.goto('/api/admin');
    await page.getByRole('button', { name: 'Entrada e aparência' }).click();
    await expect(page.getByRole('heading', { name: 'O que aparece na Início' })).toBeVisible();
}

test('o painel escolhe o que a Início mostra, e a página já sai do servidor assim', async ({
    page,
    request
}) => {
    await page.goto('/api/admin');
    await setupOwner(page);
    await openEntry(page);
    await page.getByRole('switch', { name: 'Cardápio do RU' }).uncheck();
    await page.getByRole('switch', { name: 'Últimas notícias' }).uncheck();
    await page.getByRole('switch', { name: 'Desempenho' }).uncheck();
    await page.getByLabel('Campus com que a lista abre').selectOption('todos');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByText('Salvo e registrado na auditoria.')).toBeVisible();

    // o que foi salvo volta marcado do mesmo jeito
    await openEntry(page);
    await expect(page.getByRole('switch', { name: 'Cardápio do RU' })).not.toBeChecked();
    await expect(page.getByRole('switch', { name: 'Semestre' })).toBeChecked();

    // com busca no endereço, a primeira abertura não troca de página
    const html = await (await request.get('/?inicio=1')).text();
    expect(html).toContain('<section aria-label="Semestre"');
    expect(html).not.toContain('<section aria-label="RU"');
    // a configuração inteira não viaja dentro da página
    expect(html).not.toContain('wrapped_opens');

    await login(page);
    await page.goto('/?inicio=1');
    await ready(page);
    await expect(page.getByRole('region', { name: 'Semestre' })).toBeVisible();
    await expect(
        page.getByRole('region', { name: /^(RU|Últimas notícias|Desempenho)$/ })
    ).toHaveCount(0);

    await page.goto('/comunidade');
    await ready(page);
    await expect(page.locator('summary', { hasText: 'Mais filtros' })).toHaveText('Mais filtros');
});
