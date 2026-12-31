import { describe, expect, test } from 'bun:test';

import { PLAN, useTeachingPlan } from './helpers';

describe('página e acesso ao plano de ensino', () => {
    const { renderPage, renderLink } = useTeachingPlan();

    test('matéria é o título da página, com código, turma e semestre', () => {
        const page = renderPage();
        expect(
            page.getByRole('heading', { level: 1, name: 'MATEMÁTICA DISCRETA 2' })
        ).toBeDefined();
        expect(page.getByText('FGA0108')).toBeDefined();
        expect(page.getByText(/Turma 02 · 2026\.2/)).toBeDefined();
        expect(page.getByText('Plano de ensino', { selector: 'p' })).toBeDefined();
    });

    test('página segue a estrutura de artigo com retorno à turma', () => {
        const page = renderPage();
        expect(page.getByRole('main')).toBeDefined();
        expect(page.getByRole('article', { name: 'Plano de ensino' })).toBeDefined();
        expect(page.getByRole('link', { name: 'Voltar à turma' }).getAttribute('href')).toBe(
            '/turmas/AAA'
        );
        expect(page.queryByRole('tablist')).toBeNull();
    });

    test('plano congelado não oferece atualização', () => {
        const page = renderPage();
        expect(page.queryByRole('button', { name: /atualizar/i })).toBeNull();
    });

    test('acesso aponta para a página própria do plano', () => {
        const page = renderLink({ data: PLAN, isPending: false, fetchStatus: 'idle' });
        const link = page.getByRole('link', { name: 'Plano de ensino' });
        expect(link.getAttribute('href')).toBe('/turmas/AAA/plano-de-ensino');
        expect(link.querySelectorAll('svg')).toHaveLength(1);
    });

    test('a linha do plano ocupa o lugar desde o começo e só vira atalho quando há plano', () => {
        // o plano vem do SIGAA e demora: se a linha surgisse depois, empurraria as abas sob o dedo
        for (const [plan, text] of [
            [{ data: undefined, isPending: true, fetchStatus: 'fetching' }, 'Procurando...'],
            // sem internet não há o que esperar
            [{ data: undefined, isPending: true, fetchStatus: 'paused' }, 'Não carregou'],
            [{ data: null, isPending: false, fetchStatus: 'idle' }, 'Sem plano no SIGAA'],
            [{ data: undefined, isPending: false, fetchStatus: 'idle' }, 'Não carregou']
        ] as const) {
            const page = renderLink(plan);
            expect(page.getByText('Plano de ensino')).toBeDefined();
            expect(page.getByText(text)).toBeDefined();
            expect(page.queryByRole('link')).toBeNull();
            page.unmount();
        }
    });
});
