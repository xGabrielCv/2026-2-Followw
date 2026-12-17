import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import { saveLayoutMode } from '#/lib/layout';
import { BUILTIN_SCALE_DEFAULTS, currentScale, saveDefaultScales } from '#/lib/scale';

import { useDom } from '../../helpers/dom';

const dom = useDom();
let ScaleSetting: typeof import('#/components/profile/ScaleSetting').ScaleSetting;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({ ScaleSetting } = await import('#/components/profile/ScaleSetting'));
});

afterAll(() => restoreLayoutEffect?.());

afterEach(() => {
    dom.testing.cleanup();
    window.localStorage.clear();
    document.documentElement.style.fontSize = '';
    delete document.documentElement.dataset.layout;
});

describe('ScaleSetting e padrões por modo de visualização', () => {
    test('usa 90% no automático, 85% no celular e 100% no computador e mantém linha compacta que abre pop-up conectado à Visualização', async () => {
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
        // Na lista do perfil fica só uma linha compacta sem o pop-up aberto.
        expect(view.container.querySelector('input[type="range"]')).toBeNull();
        expect(view.getByRole('status', { name: 'Proporção atual da tela' }).textContent).toBe(
            '90%'
        );

        // Trocar Visualização fora do pop-up reflete imediatamente em Tamanho da tela.
        dom.testing.act(() => {
            saveLayoutMode('mobile');
        });
        expect(view.getByRole('status', { name: 'Proporção atual da tela' }).textContent).toBe(
            '85%'
        );
        expect(view.container.textContent).toContain('Celular · padrão de 85%');

        // Clicar na linha abre o pop-up com barra ajustável conectada ao modo ativo.
        dom.testing.fireEvent.click(view.getByRole('button', { name: /Tamanho da tela/ }));
        await dom.testing.waitFor(() => {
            expect(view.getByRole('dialog')).toBeTruthy();
        });
        const range = view.getByLabelText(/Barra de tamanho da tela para Celular/);
        expect(range).toBeTruthy();
        expect(range instanceof HTMLInputElement && range.value).toBe('85');
        expect(view.getByRole('button', { name: 'PC · 100%' })).toBeTruthy();
    });

    test('permite arrastar a barra, digitar valor personalizado, trocar de modo dentro do pop-up e restaurar padrão', async () => {
        saveLayoutMode('auto');
        const view = dom.testing.render(<ScaleSetting />);
        dom.testing.fireEvent.click(view.getByRole('button', { name: /Tamanho da tela/ }));
        await dom.testing.waitFor(() => {
            expect(view.getByRole('dialog')).toBeTruthy();
        });

        // Valor personalizado inteiro (88%) via barra ou campo numérico
        const range = view.getByLabelText(/Barra de tamanho da tela para Automático/);
        dom.testing.fireEvent.change(range, { target: { value: '88' } });
        expect(currentScale()).toBe(88);
        expect(document.documentElement.style.fontSize).toBe('88%');

        // Trocar para Computador dentro do pop-up também troca o layout e lê o valor dele (100%)
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'PC · 100%' }));
        expect(document.documentElement.dataset.layout).toBe('desktop');
        expect(currentScale()).toBe(100);

        const custom = view.getByLabelText(/Valor personalizado de tamanho para Computador/);
        dom.testing.fireEvent.change(custom, { target: { value: '104' } });
        expect(currentScale()).toBe(104);

        // Restaura ao padrão definido pelo admin no modo atual
        dom.testing.act(() => {
            saveDefaultScales({ auto: 85, mobile: 80, desktop: 95 });
        });
        dom.testing.fireEvent.click(view.getByRole('button', { name: /Restaurar padrão \(95%\)/ }));
        expect(currentScale()).toBe(95);
        expect(document.documentElement.style.fontSize).toBe('95%');
    });
});
