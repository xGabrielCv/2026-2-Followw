import { expect, test } from 'bun:test';

import { useDom } from '../helpers/dom';

useDom();

const box = (checked: boolean) => {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    return input;
};
const press = (input: HTMLInputElement) => {
    input.checked = !input.checked;
    input.dispatchEvent(new window.Event('change'));
};

test('opção que depende de outra fica apagada, e as que se excluem não ficam marcadas juntas', async () => {
    const ui = new URL('../../../api/api/modules/admin/dashboard-ui.js', import.meta.url);
    const { needs, oneOf } = await import(ui.href);
    const main = box(true);
    const always = box(true);
    const forced = box(false);
    needs(main, always, forced);
    oneOf(always, forced);
    expect(always.disabled).toBe(false);

    press(forced);
    expect([always.checked, forced.checked]).toEqual([false, true]);

    press(main);
    expect([forced.checked, forced.disabled, always.disabled]).toEqual([false, true, true]);

    press(main);
    expect(forced.disabled).toBe(false);
});
