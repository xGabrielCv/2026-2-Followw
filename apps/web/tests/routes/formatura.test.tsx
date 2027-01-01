import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    Outlet,
    RouterProvider
} from '@tanstack/react-router';
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import { resetGraduationNoticeVisit } from '#/components/graduation/GraduationNotice';
import { appConfigQueryOptions, type AppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions, type Classroom } from '#/queries/classrooms';
import { curriculumQueryOptions, type CourseCurriculum } from '#/queries/curriculum';
import { meQueryOptions, type UserProfile } from '#/queries/me';
import { settingsStore } from '#/queries/settings';

import { useDom } from '../helpers/dom';

const dom = useDom();
let HubRoute: typeof import('#/routes/_app/formatura').Route;
let GraduationSection: typeof import('#/components/graduation/GraduationSection').GraduationSection;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({ Route: HubRoute } = await import('#/routes/_app/formatura'));
    ({ GraduationSection } = await import('#/components/graduation/GraduationSection'));
});

afterAll(() => restoreLayoutEffect?.());

afterEach(() => {
    dom.testing.cleanup();
    settingsStore(USER.registration).set({});
    window.localStorage.clear();
    resetGraduationNoticeVisit();
});

const MATRIX_2017: CourseCurriculum = {
    sigaa_id: 201701,
    code: '6360/1',
    course_id: 42,
    entry_semester: '2021.2',
    valid_from: '2017.1',
    active: false,
    matrix: 'ENGENHARIA DE SOFTWARE - DIURNO',
    shift: 'D',
    degree: 'Bacharelado',
    modality: 'Presencial',
    total_workload: 3480,
    required_workload: 2580,
    optional_min_workload: 900,
    complementary_min_workload: 0,
    elective_max_workload: 360,
    alternatives: [
        {
            sigaa_id: 202401,
            code: '6360/2',
            valid_from: '2024.1',
            active: true,
            shift: 'D',
            matrix: 'ENGENHARIA DE SOFTWARE - ATUAL'
        }
    ],
    periods: [
        { period: 1, subjects: [{ code: 'OBR0001', name: 'CÁLCULO SINTÉTICO', hours: 90 }] },
        { period: 2, subjects: [{ code: 'OBR0002', name: 'TCC SINTÉTICO', hours: 60 }] }
    ],
    complementary: []
};

const MATRIX_2024: CourseCurriculum = {
    ...MATRIX_2017,
    sigaa_id: 202401,
    code: '6360/2',
    valid_from: '2024.1',
    active: true,
    total_workload: 3525,
    required_workload: 2700,
    optional_min_workload: 765,
    complementary_min_workload: 60,
    alternatives: [
        {
            sigaa_id: 201701,
            code: '6360/1',
            valid_from: '2017.1',
            active: false,
            shift: 'D',
            matrix: 'ENGENHARIA DE SOFTWARE - DIURNO'
        }
    ]
};

const USER: UserProfile = {
    name: 'Estudante Teste',
    registration: '211000099',
    photo: null,
    email: null,
    bio: null,
    unit: { id: 1, code: 'FCTE', name: 'CAMPUS GAMA' },
    course: { id: 42, name: 'ENGENHARIA DE SOFTWARE', shift: 'DIURNO' },
    entry_semester: '2021.2',
    curriculum_subject_codes: ['OBR0001', 'OBR0002'],
    integralization: 67,
    workload: {
        total: 3480,
        pending_mandatory: 870,
        pending_optional: 270,
        pending_complementary: 0,
        mandatory: 2580,
        optional: 900,
        complementary: 0
    },
    period_max_workload: 480,
    min_semesters: 10,
    max_semesters: 18,
    elective_max_workload: 360,
    ira: 3.8,
    mp: 3.9,
    level: 'Graduação'
};

const HISTORY: Classroom[] = [
    {
        id: 'c1',
        number: '01',
        semester: '2026.2',
        current: true,
        status: 'cursando',
        subject: { code: 'OPT0001', name: 'Optativa Atual', hours: 60, kind: 'optional' },
        professors: []
    },
    {
        id: 'c2',
        number: '01',
        semester: '2022.1',
        current: false,
        status: 'concluido',
        grade: 'MS',
        subject: { code: 'OBR0001', name: 'Cálculo Sintético', hours: 90, kind: 'mandatory' },
        professors: []
    }
];

interface Data {
    user?: Partial<UserProfile>;
    history?: Classroom[];
    matrix?: Partial<CourseCurriculum>;
}

function createClient(flags: Record<string, boolean> = {}, data: Data = {}) {
    const client = new QueryClient({
        defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } }
    });
    const config: AppConfig = {
        flags,
        menu: {},
        menu_order: {},
        links: { automatricula: null, monitor: null, monitor_github: null },
        calendar: {},
        alert: {
            enabled: false,
            always_on: false,
            preset: 'last_day',
            title: '',
            message: '',
            mid_semester_enabled: false,
            mid_semester_every_n: 3,
            mid_semester_title: '',
            mid_semester_message: '',
            last_day_enabled: false,
            last_day_title: '',
            last_day_message: '',
            first_day_enabled: false,
            first_day_title: '',
            first_day_message: '',
            trigger_id: ''
        }
    };
    client.setQueryData(appConfigQueryOptions.queryKey, config);
    client.setQueryData(meQueryOptions.queryKey, { ...USER, ...data.user });
    client.setQueryData(allClassroomsQueryOptions.queryKey, data.history ?? HISTORY);
    client.setQueryData(curriculumQueryOptions(42, '2021.2', undefined, 3480).queryKey, {
        ...MATRIX_2017,
        ...data.matrix
    });
    client.setQueryData(curriculumQueryOptions(42, '2021.2', 202401, 3480).queryKey, MATRIX_2024);
    return client;
}

async function renderPath(path: string, flags: Record<string, boolean> = {}, data: Data = {}) {
    const client = createClient(flags, data);
    const root = createRootRoute({ component: () => <Outlet /> });
    const home = createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => <div>Página inicial</div>
    });
    const hub = createRoute({
        getParentRoute: () => root,
        path: 'formatura',
        component: HubRoute.options.component
    });
    const secao = createRoute({
        getParentRoute: () => root,
        path: 'formatura/$secao',
        component: function SectionWrapper() {
            const { secao: slug } = secao.useParams();
            return <GraduationSection secao={slug} />;
        }
    });
    const router = createRouter({
        routeTree: root.addChildren([home, hub, secao]),
        history: createMemoryHistory({ initialEntries: [path] }),
        isServer: false,
        origin: 'http://localhost'
    });
    await router.load();
    const view = dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    );
    return { view, router };
}

describe('planejamento de formatura: aviso obrigatório e matrizes', () => {
    test('abre o pop-up obrigatório e Continuar fecha o aviso mantendo no planejamento', async () => {
        const { view } = await renderPath('/formatura');
        await dom.testing.waitFor(() => {
            expect(view.getByRole('dialog')).toBeTruthy();
        });
        expect(view.container.ownerDocument.body.textContent).toContain('70%');
        expect(view.container.ownerDocument.body.textContent).toContain('TCC');

        dom.testing.act(() => {
            dom.testing.fireEvent.click(view.getByRole('button', { name: 'Continuar' }));
        });
        expect(view.queryByRole('dialog')?.hasAttribute('data-open')).toBeFalsy();
        expect(view.getByText('Previsão de formatura')).toBeTruthy();
        expect(
            view.container.querySelector('nav[aria-label="Opções do planejamento"]')
        ).toBeTruthy();
    });

    test('ao navegar para uma subopção e voltar ao planejamento o pop-up não reabre, só após sair de formatura', async () => {
        const { view, router } = await renderPath('/formatura');
        await dom.testing.waitFor(() => {
            expect(view.getByRole('dialog')).toBeTruthy();
        });
        expect(view.container.ownerDocument.body.textContent).toContain('por exemplo');

        dom.testing.act(() => {
            dom.testing.fireEvent.click(view.getByRole('button', { name: 'Continuar' }));
        });
        expect(view.queryByRole('dialog')?.hasAttribute('data-open')).toBeFalsy();

        await dom.testing.act(async () => {
            await router.navigate({ to: '/formatura/$secao', params: { secao: 'progresso' } });
        });
        await dom.testing.act(async () => {
            await router.navigate({ to: '/formatura' });
        });
        // Ao voltar da sub-opção para /formatura, o pop-up continua dispensado.
        expect(view.queryByRole('dialog')?.hasAttribute('data-open')).toBeFalsy();
    });

    test('não exibe o pop-up obrigatório quando desabilitado pelo painel admin', async () => {
        const { view } = await renderPath('/formatura', { graduation_notice: false });
        await dom.testing.waitFor(() => {
            expect(view.getByText('Previsão de formatura')).toBeTruthy();
        });
        expect(view.queryByRole('dialog')?.hasAttribute('data-open')).toBeFalsy();
        expect(view.getByRole('complementary', { name: 'Aviso de estimativa' })).toBeTruthy();
    });

    test('botão Voltar do pop-up retorna para a página inicial', async () => {
        const { view, router } = await renderPath('/formatura');
        await dom.testing.waitFor(() => {
            expect(view.getByRole('button', { name: 'Voltar' })).toBeTruthy();
        });
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'Voltar' }));
        await dom.testing.waitFor(() => {
            expect(router.state.location.pathname).toBe('/');
        });
    });

    test('seletor de matriz fica só no hub master e aplica escolha dentro das seções sem duplicar lá', async () => {
        const { view, router } = await renderPath('/formatura', { graduation_notice: false });
        await dom.testing.waitFor(() => {
            expect(view.getByLabelText('Matriz curricular do planejamento')).toBeTruthy();
        });
        const picker = view.getByLabelText('Matriz curricular do planejamento');
        dom.testing.fireEvent.change(picker, { target: { value: '202401' } });
        await dom.testing.waitFor(() => {
            expect(view.container.textContent).toContain('Matriz 6360/2 (2024.1)');
        });

        await dom.testing.act(async () => {
            await router.navigate({ to: '/formatura/$secao', params: { secao: 'progresso' } });
        });
        await dom.testing.waitFor(() => {
            expect(view.getByRole('complementary', { name: 'Aviso de estimativa' })).toBeTruthy();
        });
        // O seletor mestre não deve aparecer repetido dentro das sub-opções.
        expect(view.queryByLabelText('Matriz curricular do planejamento')).toBeNull();
        expect(view.container.textContent).toContain('variam conforme cada curso');
    });

    test('calcula percentual real de optativas na matriz inativa sem exibir seletor repetido', async () => {
        const { view } = await renderPath('/formatura/progresso');
        await dom.testing.waitFor(() => {
            expect(view.getByRole('complementary', { name: 'Aviso de estimativa' })).toBeTruthy();
        });
        expect(view.queryByLabelText('Matriz curricular do planejamento')).toBeNull();
        // 900 exigidas - 270 pendentes = 630 feitas => 630/900 = 70% (não 76%)
        expect(view.container.textContent).toContain('630h de 900h · faltam 270h');
        expect(view.container.textContent).toContain('70%');
        expect(view.container.textContent).not.toContain('76%');
    });

    test('exibe aviso de estimativa também dentro das outras opções (ex.: previsao)', async () => {
        const { view } = await renderPath('/formatura/previsao');
        await dom.testing.waitFor(() => {
            expect(view.getByRole('complementary', { name: 'Aviso de estimativa' })).toBeTruthy();
        });
        expect(view.container.textContent).toContain('por exemplo');
    });
});

describe('planejamento de formatura: o que a tela promete', () => {
    const text = (view: Awaited<ReturnType<typeof renderPath>>['view']) =>
        view.container.textContent ?? '';
    const passed = (code: string): Classroom => ({
        ...HISTORY[1],
        id: code,
        subject: { code, name: code, hours: 60, kind: 'mandatory' }
    });
    const stuck: Data = {
        matrix: {
            periods: [
                { period: 1, subjects: [{ code: 'OBR0001', name: 'CÁLCULO', hours: 90 }] },
                {
                    period: 2,
                    subjects: [
                        {
                            code: 'OBR0002',
                            name: 'TCC SINTÉTICO',
                            hours: 60,
                            prerequisites: [[{ code: 'ANTIGA1' }]]
                        }
                    ]
                }
            ]
        }
    };

    test('matéria que não coube no plano aparece, em vez de "sem pendências"', async () => {
        for (const secao of ['previsao', 'trajetoria-curta', 'meu-ritmo', 'prazo']) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- uma tela por vez no mesmo documento
            const { view } = await renderPath(`/formatura/${secao}`, {}, stuck);
            // oxlint-disable-next-line eslint/no-await-in-loop
            await dom.testing.waitFor(() =>
                expect(text(view)).toContain('Tcc Sintético (OBR0002)')
            );
            expect(text(view)).not.toContain('Sem pendências');
            expect(text(view)).not.toContain('nada a cursar');
            dom.testing.cleanup();
        }
    });

    test('o módulo livre compara com o que falta, não com o que a matriz exige', async () => {
        const { view } = await renderPath('/formatura/horas-livres', { free_credit_sim: true });
        await dom.testing.waitFor(() => expect(text(view)).toContain('pendente no SIGAA (270h)'));
        expect(text(view)).not.toContain('SIGAA (900h)');
    });

    const done = [passed('OBR0001'), passed('OBR0002')];
    const workload = { ...USER.workload!, pending_mandatory: 0, pending_optional: 0 };

    test('sem nada pendente, o prazo e a meta não inventam um mínimo de matérias', async () => {
        const data = { history: done, user: { max_semesters: 4, workload } };
        const { view } = await renderPath('/formatura/prazo', {}, data);
        await dom.testing.waitFor(() => expect(text(view)).toContain('Nada pendente além'));
        expect(text(view)).not.toContain('Nem com 10 matérias');
        expect(text(view)).not.toContain('o mínimo é');
        dom.testing.cleanup();

        const target = (await renderPath('/formatura/meta-semestre', {}, data)).view;
        await dom.testing.waitFor(() =>
            expect(text(target)).toContain('Não há matérias pendentes no plano')
        );
        expect(text(target)).not.toContain('0 semestres');
    });

    test('obrigatórias cumpridas não escondem as optativas que faltam', async () => {
        const data = { history: done, user: { workload: { ...workload, pending_optional: 660 } } };
        // 660h são onze optativas: três semestres de cinco
        for (const [secao, esperado] of [
            ['previsao', '2028.1'],
            ['trajetoria-curta', '660h de optativas'],
            ['meta-semestre', '660h de optativas em 2 semestres'],
            ['proxima-grade', '5 optativas à sua escolha'],
            ['prazo', 'contando as optativas que faltam']
        ]) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- uma tela por vez no mesmo documento
            const { view } = await renderPath(`/formatura/${secao}`, {}, data);
            // oxlint-disable-next-line eslint/no-await-in-loop
            await dom.testing.waitFor(() => expect(text(view)).toContain(esperado));
            expect(text(view)).not.toContain('Sem pendências');
            dom.testing.cleanup();
        }
    });

    test('na matriz automática valem as pendências oficiais do SIGAA', async () => {
        const { view } = await renderPath(
            '/formatura/progresso',
            {},
            { matrix: { total_workload: 3600, required_workload: 2700 } }
        );
        await dom.testing.waitFor(() => expect(text(view)).toContain('630h de 900h · faltam 270h'));
    });
});
