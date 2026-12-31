import { expect, test, type Page } from '@playwright/test';

import { resetAdmin, setupOwner } from './helpers/admin';

type Option = { name: string; value: string };

/** Páginas de um formulário só, em que uma opção não muda nem esconde as outras. */
const PAGES = ['limits', 'entry', 'vinculos', 'notify', 'sync'];

async function open(page: Page, view: string, content = '#main form') {
    await page.goto('/api/admin');
    await expect(page.locator('#app')).toHaveClass('ready');
    await page.evaluate(
        (name) => document.querySelector<HTMLElement>(`nav [data-view="${name}"]`)!.click(),
        view
    );
    await expect(page.locator('#main')).toHaveAttribute('data-view', view);
    await expect(page.locator(content).first()).toBeAttached();
}

const FIELDS = '#main form :is(input[type="checkbox"], input[type="number"], select)';

const read = (page: Page) =>
    page.locator(FIELDS).evaluateAll((fields) =>
        fields.flatMap((field): Option[] => {
            const select = field instanceof HTMLSelectElement;
            if (!select && !(field instanceof HTMLInputElement)) return [];
            const name = field.ariaLabel || field.closest('label')?.innerText || field.name;
            const value =
                !select && field.type === 'checkbox' ? String(field.checked) : field.value;
            return [{ name: name.trim().split('\n')[0], value }];
        })
    );

/** Outro valor que o próprio campo aceita, para cada opção. */
const others = (page: Page) =>
    page.locator(FIELDS).evaluateAll((fields) =>
        fields.flatMap((field): string[] => {
            if (field instanceof HTMLSelectElement)
                return [[...field.options].find((item) => !item.selected)?.value ?? field.value];
            if (!(field instanceof HTMLInputElement)) return [];
            if (field.type === 'checkbox') return [String(!field.checked)];
            const step = Number(field.step) || 1;
            const next = Number(field.value) + step;
            const fits = !field.max || next <= Number(field.max);
            return [String(fits ? next : Number(field.value) - step)];
        })
    );

/** Um campo por vez, procurado de novo: há formulários que se redesenham a cada mudança. */
const fill = (page: Page, values: string[]) =>
    page.evaluate(
        ([selector, wanted]) => {
            for (const [index, value] of wanted.entries()) {
                const field = document.querySelectorAll(selector)[index];
                if (field instanceof HTMLInputElement && field.type === 'checkbox') {
                    if (String(field.checked) !== value) field.click();
                } else if (
                    field instanceof HTMLInputElement ||
                    field instanceof HTMLSelectElement
                ) {
                    field.value = value;
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                    field.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        },
        [FIELDS, values] as const
    );

/** Alguns formulários pedem confirmação antes de gravar. */
async function save(page: Page) {
    const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
    await page.locator('#main form button.primary').last().click();
    const confirm = page.getByRole('dialog').locator('button.primary, button.danger').last();
    await Promise.race([saved, confirm.click()]);
    expect((await saved).status()).toBe(200);
}

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('cada opção do painel é gravada, volta igual ao recarregar e pode ser desfeita', async ({
    page
}) => {
    test.setTimeout(180_000);
    await setupOwner(page);
    // oxlint-disable no-await-in-loop -- uma página de cada vez, para saber de quem é o problema
    for (const view of PAGES) {
        await test.step(view, async () => {
            await open(page, view);
            const before = await read(page);
            expect(before.length).toBeGreaterThan(3);

            await fill(page, await others(page));
            const chosen = await read(page);
            expect(chosen.filter(({ value }, i) => value === before[i].value)).toEqual([]);
            await save(page);
            await open(page, view);
            expect(await read(page)).toEqual(chosen);

            await fill(
                page,
                before.map(({ value }) => value)
            );
            await save(page);
            await open(page, view);
            expect(await read(page)).toEqual(before);
        });
    }
    // oxlint-enable no-await-in-loop
});

test('cada interruptor de Sistema grava na hora', async ({ page }) => {
    test.setTimeout(180_000);
    resetAdmin();
    await setupOwner(page);
    const states = () =>
        page
            .locator('#main input[role="switch"]')
            .evaluateAll((fields) =>
                fields.map((field) => field instanceof HTMLInputElement && field.checked)
            );
    const press = async () => {
        const switches = page.locator('#main input[role="switch"]');
        // oxlint-disable no-await-in-loop -- cada interruptor grava antes do próximo
        for (let i = 0; i < (await switches.count()); i++) {
            const saved = page.waitForResponse((response) => response.request().method() === 'PUT');
            await switches.nth(i).evaluate((field: HTMLInputElement) => field.click());
            expect((await saved).status()).toBe(200);
            await expect(switches.nth(i)).toBeEnabled();
        }
        // oxlint-enable no-await-in-loop
    };
    const openSystem = () => open(page, 'system', '#main input[role="switch"]');
    await openSystem();
    const before = await states();
    expect(before.length).toBeGreaterThan(20);
    await press();
    await openSystem();
    expect(await states()).toEqual(before.map((on) => !on));
    await press();
    await openSystem();
    expect(await states()).toEqual(before);
});
