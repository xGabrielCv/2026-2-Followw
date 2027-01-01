import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    Outlet,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, expect, test } from 'bun:test';

import type { AcademicState, FlowSubject } from '#/lib/curriculum/types';

import {
    type ManualCompletion,
    ManualCompletionContext
} from '#/components/curriculum/ManualCompletion';
import { SubjectDetails } from '#/components/curriculum/SubjectDetails';
import { Dialog } from '#/components/ui/dialog';
import { normalizeCurriculum } from '#/lib/curriculum/model';
import { currentRegularSemester, nextRegularSemester } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import { parseRouterSearch, stringifyRouterSearch, validateSearch } from '#/lib/search-params';
import { offerSemestersQueryOptions } from '#/queries/subjects';

import { curriculum, type RawSubject } from '../../helpers/curriculum';
import { useDom } from '../../helpers/dom';

const dom = useDom();
const matrix = (subject: RawSubject) =>
    curriculum(
        {
            sigaa_id: 1,
            code: '01',
            course_id: 42,
            entry_semester: '2024.2',
            active: true,
            valid_from: '2024.1',
            matrix: 'Teste',
            shift: null,
            periods: [
                {
                    period: 1,
                    subjects: [
                        { code: 'A', name: 'CÁLCULO 1' },
                        { code: 'C', name: 'PROGRAMAÇÃO' }
                    ]
                },
                { period: 2, subjects: [subject] }
            ]
        },
        { EXTERNA: 'ÁLGEBRA LINEAR' }
    );
const flowSubject = (raw: RawSubject): FlowSubject =>
    normalizeCurriculum(matrix(raw)).byCode.get(raw.code)!;
const subject = flowSubject({
    code: 'B',
    name: 'ESTRUTURAS DE DADOS 1',
    prerequisites: [['A', 'EXTERNA'], ['C']],
    equivalences: [['C']]
});
afterEach(() => dom.testing.cleanup());
async function renderDetails(
    item = subject,
    state?: AcademicState,
    unlocks?: FlowSubject[],
    manual: ManualCompletion | null = null,
    offer: string[] = []
) {
    const client = new QueryClient();
    client.setQueryData(offerSemestersQueryOptions.queryKey, offer);
    const root = createRootRoute({ component: Outlet });
    const flow = createRoute({
        getParentRoute: () => root,
        path: '/cursos/$id',
        component: () => (
            <ManualCompletionContext value={manual}>
                <Dialog>
                    <SubjectDetails subject={item} state={state} unlocks={unlocks} />
                </Dialog>
            </ManualCompletionContext>
        )
    });
    const search = createRoute({
        getParentRoute: () => root,
        path: '/buscar',
        validateSearch,
        component: () => <p>Resultados das turmas</p>
    });
    const router = createRouter({
        routeTree: root.addChildren([flow, search]),
        history: createMemoryHistory({
            initialEntries: ['/cursos/42?category=courses&q=original']
        }),
        parseSearch: parseRouterSearch,
        stringifySearch: stringifyRouterSearch
    });
    await router.load();
    const page = dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    );
    return { ...page, router };
}

test('lista as relações por alternativa, sem código e apenas pelos nomes do catálogo', async () => {
    const page = await renderDetails(subject, 'enrolled');
    await page.findByText('Alternativa 1');
    const [prerequisites] = page.getAllByRole('definition');
    const items = [...prerequisites.querySelectorAll('li li')].map((item) => item.textContent);
    expect(items).toEqual(['Cálculo 1', 'Álgebra Linear', 'Programação']);
    expect(page.getByText('Alternativa 2')).toBeDefined();
    expect(page.getByRole('heading', { name: 'Estruturas de Dados 1' })).toBeDefined();
    expect(page.getByText('Equivalências')).toBeDefined();
    expect(page.queryByText('Correquisitos')).toBeNull();
    expect(page.container.textContent).not.toContain('fora do fluxo');
    expect(page.container.textContent).not.toContain('Nenhum informado');
    expect(page.container.textContent).not.toContain('As linhas tracejadas');
    expect(page.container.textContent).not.toContain('EXTERNA');
    expect(page.getByRole('button', { name: 'Fechar detalhes da matéria' })).toBeDefined();
});

test('lista as matérias que ela desbloqueia', async () => {
    const page = await renderDetails(flowSubject({ code: 'A', name: 'CÁLCULO 1' }), undefined, [
        subject,
        flowSubject({ code: 'D', name: 'CÁLCULO 2' })
    ]);
    expect(page.getByText('Desbloqueia')).toBeDefined();
    expect(page.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'Estruturas de Dados 1',
        'Cálculo 2'
    ]);
});

test('oculta seções sem relações ou sem nomes disponíveis no catálogo', async () => {
    const page = await renderDetails(
        flowSubject({
            code: 'B',
            name: 'ESTRUTURAS DE DADOS 1',
            prerequisites: [['DESCONHECIDA']],
            corequisites: [],
            equivalences: null
        })
    );
    expect(page.queryByText('Pré-requisitos')).toBeNull();
    expect(page.queryByText('Correquisitos')).toBeNull();
    expect(page.queryByText('Equivalências')).toBeNull();
    expect(page.queryByText('Desbloqueia')).toBeNull();
    expect(page.container.textContent).not.toContain('DESCONHECIDA');
});

test('exibe somente os requisitos que a API seleciona, como na busca de turmas', async () => {
    const page = await renderDetails(
        flowSubject({
            code: 'B',
            name: 'ESTRUTURAS DE DADOS 1',
            prerequisites: [['A', 'EXTERNA'], ['C']],
            curriculum_prerequisites: [['C']],
            equivalences: [['A'], ['C']],
            offered_equivalences: [['A']]
        })
    );
    expect(page.getByText('Programação')).toBeDefined();
    expect(page.getByText('Cálculo 1')).toBeDefined();
    expect(page.container.textContent).not.toContain('Álgebra Linear');
});

test('avisa quando nenhum requisito está na matriz ou tem turmas', async () => {
    const page = await renderDetails(
        flowSubject({
            code: 'B',
            name: 'ESTRUTURAS DE DADOS 1',
            prerequisites: [['A', 'EXTERNA']],
            curriculum_prerequisites: []
        })
    );
    expect(page.getByText('Pré-requisitos')).toBeDefined();
    expect(
        page.getByText('Nenhuma alternativa na matriz ou com turmas no semestre.')
    ).toBeDefined();
});

test('omite o estado acadêmico ao consultar uma matéria de outro curso', async () => {
    const page = await renderDetails(flowSubject({ code: 'A', name: 'CÁLCULO 1' }));
    expect(page.getByText('1º semestre')).toBeDefined();
    expect(page.container.textContent).not.toMatch(
        /Concluída|Em curso|Pendente|Atrasada|Histórico indisponível/
    );
});

test('turmas do semestre atual abre a busca pelo código da matéria sem herdar o filtro anterior', async () => {
    const page = await renderDetails();
    const link = page.getByRole('link', { name: 'Turmas do semestre atual' });
    dom.testing.fireEvent.click(link, { button: 0 });
    await dom.testing.waitFor(() => expect(page.router.state.location.pathname).toBe('/buscar'));
    expect(page.router.state.location.search).toEqual({ q: 'B', category: 'classrooms' });
    expect(page.queryByRole('link', { name: 'Turmas do semestre atual' })).toBeNull();
});

test('com a oferta do próximo semestre publicada, leva às turmas dele para montar a grade', async () => {
    const current = currentRegularSemester(nowInBrasilia().date);
    const next = nextRegularSemester(current);
    const page = await renderDetails(subject, 'pending', undefined, null, [next, current]);
    const link = page.getByRole('link', { name: new RegExp(`Planejar ${next}`) });
    expect(link.classList.contains('bg-primary')).toBe(true);
    dom.testing.fireEvent.click(link, { button: 0 });
    await dom.testing.waitFor(() => expect(page.router.state.location.pathname).toBe('/buscar'));
    expect(page.router.state.location.search).toEqual({
        q: 'B',
        category: 'classrooms',
        semester: next
    });
});

test('sem a oferta do próximo semestre, avisa e matéria concluída não oferece planejar', async () => {
    const pending = await renderDetails(subject, 'pending');
    expect(pending.container.textContent).toContain('ainda não saiu');
    dom.testing.cleanup();
    const current = currentRegularSemester(nowInBrasilia().date);
    const done = await renderDetails(subject, 'completed', undefined, null, [
        nextRegularSemester(current)
    ]);
    expect(done.queryByRole('link', { name: /Planejar/ })).toBeNull();
});
const manual = (codes: string[], toggled: string[] = []): ManualCompletion => ({
    codes: new Set(codes),
    toggle: async (code) => {
        toggled.push(code);
    },
    pending: false,
    failed: false
});

test('permite marcar como concluída a matéria pendente do próprio fluxo', async () => {
    const toggled: string[] = [];
    const page = await renderDetails(subject, 'overdue', undefined, manual([], toggled));
    dom.testing.fireEvent.click(page.getByRole('button', { name: 'Marcar como concluída' }));
    expect(toggled).toEqual(['B']);
});

test('marcação manual pode ser desfeita, mas concluída pelo histórico não oferece botão', async () => {
    const marked = await renderDetails(subject, 'completed', undefined, manual(['B']));
    expect(marked.getByRole('button', { name: 'Desmarcar conclusão manual' })).toBeDefined();
    dom.testing.cleanup();
    const approved = await renderDetails(subject, 'completed', undefined, manual([]));
    expect(approved.queryByRole('button', { name: /concluída/ })).toBeNull();
    dom.testing.cleanup();
    const otherCourse = await renderDetails(subject, 'pending');
    expect(otherCourse.queryByRole('button', { name: 'Marcar como concluída' })).toBeNull();
});

test('separa equivalências específicas em seção própria', async () => {
    const page = await renderDetails(
        flowSubject({
            code: 'B',
            name: 'ESTRUTURAS DE DADOS 1',
            equivalences: [['A']],
            specific_equivalences: [['C']]
        })
    );
    expect(page.getByText('Equivalências')).toBeDefined();
    expect(page.getByText('Cálculo 1')).toBeDefined();
    expect(page.getByText('Equivalências específicas')).toBeDefined();
    expect(page.getByText('Programação')).toBeDefined();
});
