import { afterEach, describe, expect, test } from 'bun:test';

import { ScaleSetting } from '#/components/profile/ScaleSetting';
import { saveLayoutMode } from '#/lib/layout';
import { BUILTIN_SCALE_DEFAULTS, currentScale, saveDefaultScales, saveScale } from '#/lib/scale';

import { useDom } from '../../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
    window.localStorage.clear();
    document.documentElement.style.fontSize = '';
    delete document.documentElement.dataset.layout;
});

const input = (element: HTMLElement) => {
    if (!(element instanceof HTMLInputElement)) throw new Error('não é um campo');
    return element;
};
const open = () => {
    const view = dom.testing.render(<ScaleSetting />);
    return {
        view,
        bar: input(view.getByRole('slider')),
        field: input(view.getByRole('spinbutton'))
    };
};

describe('tamanho da tela por modo de visualização', () => {
    test('90% no automático, 85% no celular e 100% no computador, e acompanha a troca de modo', () => {
        saveLayoutMode('auto');
        expect(BUILTIN_SCALE_DEFAULTS).toEqual({ auto: 90, mobile: 85, desktop: 100 });
        const { view, bar, field } = open();
        expect([bar.value, field.value]).toEqual(['90', '90']);
        expect(view.container.textContent).toContain('Automático · no padrão');

        dom.testing.act(() => saveLayoutMode('mobile'));
        expect([bar.value, field.value]).toEqual(['85', '85']);
        expect(view.container.textContent).toContain('Celular · no padrão');
        expect(document.documentElement.style.fontSize).toBe('85%');

        dom.testing.act(() => saveLayoutMode('desktop'));
        expect(field.value).toBe('100');
        expect(document.documentElement.style.fontSize).toBe('');
    });

    test('muda pela barra, pelo número e pelos tamanhos prontos', () => {
        saveLayoutMode('auto');
        const { view, bar, field } = open();
        dom.testing.fireEvent.change(bar, { target: { value: '88' } });
        expect(currentScale()).toBe(88);
        expect(document.documentElement.style.fontSize).toBe('88%');

        dom.testing.fireEvent.change(field, { target: { value: '104' } });
        expect(currentScale()).toBe(104);

        dom.testing.fireEvent.click(view.getByRole('button', { name: '110%' }));
        expect(currentScale()).toBe(110);
        expect(view.getByRole('button', { name: '110%' }).getAttribute('aria-pressed')).toBe(
            'true'
        );
    });

    test('um número fora da faixa espera a pessoa terminar e depois entra no limite', () => {
        saveLayoutMode('auto');
        const { field } = open();
        dom.testing.fireEvent.change(field, { target: { value: '1' } });
        expect(currentScale()).toBe(90);
        expect(field.value).toBe('1');
        dom.testing.fireEvent.change(field, { target: { value: '150' } });
        dom.testing.fireEvent.blur(field);
        expect(currentScale()).toBe(120);
        dom.testing.fireEvent.change(field, { target: { value: '' } });
        dom.testing.fireEvent.blur(field);
        expect(field.value).toBe('120');
    });

    test('passar pelo campo sem mudar nada não transforma o padrão em escolha', () => {
        saveLayoutMode('auto');
        const { view, field } = open();
        dom.testing.fireEvent.focus(field);
        dom.testing.fireEvent.blur(field);
        expect(view.container.textContent).toContain('no padrão');
    });

    test('volta ao padrão do painel, um modo por vez ou todos', () => {
        saveLayoutMode('desktop');
        saveScale(104);
        saveDefaultScales({ auto: 85, mobile: 80, desktop: 95 });
        const { view } = open();
        expect(view.container.textContent).toContain('Computador · o padrão é 95%');
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'Restaurar padrão (95%)' }));
        expect(currentScale()).toBe(95);

        dom.testing.act(() => {
            saveScale(104, 'desktop');
            saveScale(110, 'mobile');
        });
        dom.testing.fireEvent.click(
            view.getByRole('button', { name: 'Restaurar todas as visualizações' })
        );
        expect(currentScale()).toBe(95);
        expect(view.queryByRole('button', { name: /Restaurar/ })).toBeNull();
    });
});
