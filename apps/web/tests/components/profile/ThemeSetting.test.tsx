import { afterEach, describe, expect, test } from 'bun:test';

import { ThemeSetting } from '#/components/profile/ThemeSetting';
import { readTheme, saveTheme } from '#/lib/theme';

import { useDom } from '../../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
    saveTheme('system');
    delete document.documentElement.dataset.theme;
});

describe('ThemeSetting', () => {
    test('mostra as três opções e guarda a escolhida', () => {
        const view = dom.testing.render(<ThemeSetting />);
        const option = (name: string) => view.getByRole('button', { name });
        expect(option('Sistema').getAttribute('aria-pressed')).toBe('true');

        dom.testing.fireEvent.click(option('Escuro'));

        expect(readTheme()).toBe('dark');
        expect(document.documentElement.dataset.theme).toBe('dark');
        expect(option('Escuro').getAttribute('aria-pressed')).toBe('true');
        expect(view.getByText('Sempre escuro neste aparelho.')).toBeTruthy();

        dom.testing.fireEvent.click(option('Sistema'));

        expect(readTheme()).toBe('system');
        expect(view.getByText('Acompanha o tema do aparelho.')).toBeTruthy();
    });

    test('acompanha a troca feita pelo botão do cabeçalho', () => {
        const view = dom.testing.render(<ThemeSetting />);

        dom.testing.act(() => saveTheme('light'));

        expect(view.getByText('Sempre claro neste aparelho.')).toBeTruthy();
    });
});
