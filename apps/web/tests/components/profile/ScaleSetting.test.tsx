import { afterEach, describe, expect, test } from 'bun:test';

import { ScaleSetting } from '#/components/profile/ScaleSetting';
import { saveLayoutMode } from '#/lib/layout';
import { BUILTIN_SCALE_DEFAULTS, currentScale, saveDefaultScales } from '#/lib/scale';

import { useDom } from '../../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
    window.localStorage.clear();
    document.documentElement.style.fontSize = '';
    delete document.documentElement.dataset.layout;
});

describe('ScaleSetting e padrões por modo de visualização', () => {
    test('usa 90% no automático, 85% no celular e 100% no computador sem slider de arrastar', () => {
        saveLayoutMode('auto');
        expect(BUILTIN_SCALE_DEFAULTS).toEqual({ auto: 90, mobile: 85, desktop: 100 });
        expect(currentScale()).toBe(90);

        saveLayoutMode('mobile');
        expect(currentScale()).toBe(85);
        expect(document.documentElement.style.fontSize).toBe('85%');

        saveLayoutMode('desktop');
        expect(currentScale()).toBe(100);
        expect(document.documentElement.style.fontSize).toBe('');

        saveLayoutMode('auto');
        const view = dom.testing.render(<ScaleSetting />);
        expect(view.container.querySelector('input[type="range"]')).toBeNull();
        expect(view.getByRole('status', { name: 'Proporção atual da tela' }).textContent).toBe(
            '90%'
        );
    });

    test('permite ajustar pelos botões de atalho, + / - e painel admin e restaurar o padrão', () => {
        saveLayoutMode('auto');
        const view = dom.testing.render(<ScaleSetting />);

        // Ajusta pelo atalho de 95%
        dom.testing.fireEvent.click(view.getByRole('button', { name: '95%' }));
        expect(currentScale()).toBe(95);
        expect(document.documentElement.style.fontSize).toBe('95%');

        // Aumenta para 100%
        dom.testing.fireEvent.click(
            view.getByRole('button', { name: /Aumentar tamanho da tela em Automático/ })
        );
        expect(currentScale()).toBe(100);

        // Restaura ao padrão definido pelo admin (85% após ajuste do admin)
        dom.testing.act(() => {
            saveDefaultScales({ auto: 85, mobile: 80, desktop: 105 });
        });
        dom.testing.fireEvent.click(view.getByRole('button', { name: /Voltar ao padrão/ }));
        expect(currentScale()).toBe(85);
        expect(document.documentElement.style.fontSize).toBe('85%');
    });
});
