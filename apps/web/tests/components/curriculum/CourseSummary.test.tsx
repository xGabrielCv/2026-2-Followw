import type { Middleware } from 'openapi-fetch';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterProvider,
    createMemoryHistory,
    createRootRoute,
    createRouter
} from '@tanstack/react-router';
import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import type { CourseSummaryProps } from '#/components/curriculum/CourseSummary';
import type { PublicCourse } from '#/queries/courses';
import type { CourseCurriculum } from '#/queries/curriculum';

import { appConfigQueryOptions } from '#/queries/app-config';
import { apiClient } from '#/queries/client';
import { courseQueryOptions } from '#/queries/courses';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { type CourseIndicatorsDetail, courseIndicatorsQueryOptions } from '#/queries/indicators';

import { useDom } from '../../helpers/dom';

const dom = useDom();
let CourseSummary: typeof import('#/components/curriculum/CourseSummary').CourseSummary;
let MatrixPicker: typeof import('#/components/curriculum/MatrixPicker').MatrixPicker;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({ CourseSummary } = await import('#/components/curriculum/CourseSummary'));
    ({ MatrixPicker } = await import('#/components/curriculum/MatrixPicker'));
});

afterAll(() => restoreLayoutEffect?.());
const course: PublicCourse = {
    id: 42,
    sigaa_id: 100,
    name: 'ENGENHARIA DE SOFTWARE',
    shift: 'DIURNO',
    unit: { id: 1, code: 'FCTE', name: 'FACULDADE DE CIÊNCIAS E TECNOLOGIAS EM ENGENHARIA' },
    degree: 'Bacharelado',
    level: 'Graduação'
};
const matrix: CourseCurriculum = {
    sigaa_id: 2,
    code: '0123',
    course_id: 42,
    entry_semester: '2026.2',
    valid_from: '2024.1',
    matrix: 'ENGENHARIA DE SOFTWARE/FCTE - Bacharelado - Presencial - D',
    shift: 'D',
    degree: 'Bacharelado',
    modality: 'Presencial',
    periods: [
        { period: 1, subjects: [{ code: 'A', name: 'Base', hours: 60 }] },
        { period: 2, subjects: [{ code: 'B', name: 'Prática', hours: 30 }] }
    ],
    complementary: []
};
const emptyIndicators = (courseId: number): CourseIndicatorsDetail => ({
    course_id: courseId,
    pas_latest: null,
    pas_average: null,
    pas_cycle: null,
    pas_history: [],
    latest_metrics: null,
    historical_metrics: [],
    tamburetei_slug: null,
    updated_at: null
});
let client: QueryClient;
let middleware: Middleware;
let requests: string[];
beforeEach(() => {
    client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, {
        flags: {},
        menu: {},
        entry: {}
    } as never);
    client.setQueryData(courseQueryOptions(course.id).queryKey, course);
    client.setQueryData(curriculumQueryOptions(course.id, '2026.2').queryKey, matrix);
    client.setQueryData(
        courseIndicatorsQueryOptions(course.id, matrix.degree, matrix.modality).queryKey,
        emptyIndicators(course.id)
    );
    client.setQueryData(
        courseIndicatorsQueryOptions(course.id, null, null).queryKey,
        emptyIndicators(course.id)
    );
    requests = [];
    middleware = {
        onRequest: ({ request }) => {
            requests.push(new URL(request.url).pathname);
            return Response.json({ detail: 'Indisponível' }, { status: 503 });
        }
    };
    apiClient.use(middleware);
});
afterEach(() => {
    dom.testing.cleanup();
    client.clear();
    apiClient.eject(middleware);
});
function renderSummary(props: CourseSummaryProps = { course, entrySemester: '2026.2' }) {
    return dom.testing.render(
        <QueryClientProvider client={client}>
            <CourseSummary {...props} />
        </QueryClientProvider>
    );
}

test('permite consultar outra habilitação da mesma vigência', () => {
    const option = { ...matrix, sigaa_id: 3, code: '0124', matrix: 'Outra habilitação' };
    client.setQueryData(curriculumQueryOptions(course.id, '2026.2').queryKey, {
        ...matrix,
        alternatives: [option]
    });
    let chosen: number | undefined;
    const page = dom.testing.render(
        <QueryClientProvider client={client}>
            <MatrixPicker
                courseId={course.id}
                entrySemester="2026.2"
                onChange={(id) => {
                    chosen = id;
                }}
            />
        </QueryClientProvider>
    );
    const select = page.getByRole('combobox', { name: 'Matriz para consulta' });
    dom.testing.fireEvent.change(select, { target: { value: '3' } });
    expect(chosen).toBe(3);
});

test('resume unidade, turno, grau e matriz do curso com os dados já salvos', () => {
    const page = renderSummary();
    expect(page.getByRole('heading', { name: 'ENGENHARIA DE SOFTWARE' })).toBeDefined();
    expect(page.getByText('FCTE').parentElement?.textContent).toBe('FCTE · Matriz 0123 - 2024.1');
    expect(page.getByText('Diurno · Presencial')).toBeDefined();
    expect(page.getByText('Bacharelado')).toBeDefined();
    expect(page.getByText('Faculdade de Ciências e Tecnologias em Engenharia')).toBeDefined();
    expect(page.getByText('2 semestres · 2 matérias obrigatórias')).toBeDefined();
    expect(page.queryByText(matrix.matrix)).toBeNull();
    expect(requests).toEqual([]);
});

test('consulta a matriz do curso exibido sem reaproveitar a de outro curso', async () => {
    const other = { ...course, id: 99, name: 'ADMINISTRAÇÃO', shift: 'NOTURNO' };
    client.setQueryData(courseQueryOptions(other.id).queryKey, other);
    client.setQueryData(
        courseIndicatorsQueryOptions(other.id, null, null).queryKey,
        emptyIndicators(other.id)
    );
    const page = renderSummary({ course: other, entrySemester: '2026.2' });
    await dom.testing.waitFor(() =>
        expect(requests).toEqual(['/api/public/courses/99/curriculum'])
    );
    expect(page.getByText('Noturno')).toBeDefined();
    expect(page.queryByText('Bacharelado')).toBeNull();
});

test('sem semestre nem catálogo exibe apenas o que está disponível', async () => {
    client.removeQueries({ queryKey: courseQueryOptions(course.id).queryKey });
    const page = renderSummary({ course: { ...course, shift: null } });
    expect(page.getByText('Turno não informado')).toBeDefined();
    expect(page.getByText('Unidade não informada')).toBeDefined();
    expect(page.queryByText(/semestres/)).toBeNull();
    await dom.testing.waitFor(() => expect(requests).toEqual(['/api/public/courses/42']));
});

test('turno da matriz cobre o curso sem turno no catálogo', () => {
    const page = renderSummary({ course: { ...course, shift: null }, entrySemester: '2026.2' });
    expect(page.getByText('Diurno · Presencial')).toBeDefined();
});

test('contagem inclui somente matérias únicas que aparecem no fluxo', () => {
    client.setQueryData(curriculumQueryOptions(course.id, '2026.2').queryKey, {
        ...matrix,
        periods: [
            { period: 0, subjects: [{ code: 'FORA', name: 'Fora dos semestres' }] },
            {
                period: 1,
                subjects: [
                    { code: 'A', name: 'Base' },
                    { code: 'SEM_NOME', name: null },
                    { code: 'VAZIO', name: '   ' }
                ]
            },
            {
                period: 2,
                subjects: [
                    { code: 'A', name: 'Base repetida' },
                    { code: 'B', name: 'Prática' }
                ]
            }
        ],
        complementary: [{ code: 'OPT', name: 'Optativa fora do fluxo' }]
    });
    const page = renderSummary();
    expect(page.getByText('2 semestres · 2 matérias obrigatórias')).toBeDefined();
});

test('matriz vazia usa o singular e o plural corretos', () => {
    client.setQueryData(curriculumQueryOptions(course.id, '2026.2').queryKey, {
        ...matrix,
        periods: [{ period: 1, subjects: [{ code: 'A', name: 'Base' }] }]
    });
    const page = renderSummary();
    expect(page.getByText('1 semestre · 1 matéria obrigatória')).toBeDefined();
});

test('usa a unidade recebida do perfil sem consultar o catálogo público', async () => {
    client.removeQueries({ queryKey: courseQueryOptions(course.id).queryKey });
    const page = renderSummary({
        course,
        entrySemester: '2026.2',
        unit: course.unit,
        fetchCourse: false
    });
    expect(page.getByText('FCTE').parentElement?.textContent).toBe('FCTE · Matriz 0123 - 2024.1');
    expect(page.getByText('Faculdade de Ciências e Tecnologias em Engenharia')).toBeDefined();
    expect(requests).toEqual([]);
});

test('exibe nota de corte PAS, média histórica, indicadores DPO e exportação no drawer', async () => {
    client.setQueryData(
        courseIndicatorsQueryOptions(course.id, matrix.degree, matrix.modality).queryKey,
        {
            course_id: course.id,
            pas_latest: 38.131,
            pas_average: 35.5,
            pas_cycle: '2023-2025',
            pas_history: [
                {
                    ciclo: '2023-2025',
                    sistema: 'Sistema Universal',
                    url: 'https://cdn.cebraspe.org.br/pas.pdf',
                    modalidades: [
                        { id: 'universal', sistema: 'Sistema Universal', descricao: 'Ampla' }
                    ],
                    nome: 'Engenharia de Software',
                    campus: 'FCTE',
                    grau: 'Bacharelado',
                    graus: ['Bacharelado'],
                    turno: 'Diurno',
                    minimo: '38.131',
                    maximo: '90.000',
                    pagina: 4,
                    ingresso_conjunto: true,
                    cotas: { universal: { minimo: '38.131', maximo: '90.000' } }
                },
                {
                    ciclo: '2022-2024',
                    sistema: 'Sistema Universal',
                    url: 'https://cdn.cebraspe.org.br/pas-2022.pdf',
                    modalidades: [],
                    nome: 'Engenharia de Software',
                    campus: 'FCTE',
                    grau: 'Bacharelado',
                    graus: ['Bacharelado'],
                    turno: 'Diurno',
                    minimo: '32.869',
                    maximo: '88.000',
                    pagina: 4,
                    ingresso_conjunto: true,
                    cotas: {}
                }
            ],
            latest_metrics: {
                ano: 2024,
                matriculados: 1193,
                ingressantes: 255,
                concluintes: 178,
                trancados: 58,
                desvinculados: 64,
                taxa_sucesso: 69.8,
                taxa_evasao: 5.36
            },
            historical_metrics: [
                {
                    ano: 2024,
                    matriculados: 1193,
                    ingressantes: 255,
                    concluintes: 178,
                    trancados: 58,
                    desvinculados: 64,
                    taxa_sucesso: 69.8,
                    taxa_evasao: 5.36
                }
            ],
            tamburetei_slug: 'engenharia-de-software-diurno',
            updated_at: '2026-11-25T03:00:00+00:00'
        }
    );
    const page = renderSummary();
    const pasTrigger = await page.findByRole('button', { name: /Notas de corte/ });
    expect(pasTrigger.textContent).toContain('38,131');
    expect(pasTrigger.textContent).toContain('35,500');
    expect(pasTrigger.getAttribute('aria-expanded')).toBe('false');
    dom.testing.fireEvent.click(pasTrigger);
    await dom.testing.waitFor(() => expect(pasTrigger.getAttribute('aria-expanded')).toBe('true'));
    dom.testing.fireEvent.click(page.getByRole('button', { name: 'Fechar' }));
    await dom.testing.waitFor(() => expect(pasTrigger.getAttribute('aria-expanded')).toBe('false'));

    const statsTrigger = await page.findByRole('button', { name: /Estatísticas do curso/ });
    expect(statsTrigger.textContent).toContain('1.193 matriculados');
    expect(statsTrigger.textContent).toContain('69,8%');
    expect(statsTrigger.getAttribute('aria-expanded')).toBe('false');
});

test('exibe edição preliminar e métricas expandidas do DPO no diálogo do curso', async () => {
    const previewMetrics = {
        ano: 2025,
        preliminar: true,
        ano_evasao: 2024,
        matriculados: 1210,
        ingressantes: 260,
        concluintes: null,
        trancados: null,
        desvinculados: null,
        taxa_sucesso: null,
        taxa_evasao: 5.36,
        pcd: 14,
        bolsas_pesquisa: 42,
        disciplinas: {
            matriculas: 3100,
            aprovados: 2468,
            reprovados: 432,
            trancados: 200,
            taxa_aprovacao: 79.6,
            taxa_reprovacao: 13.9,
            taxa_trancamento: 6.5
        },
        ingresso_vias: { vestibular: 55, pas: 110, enem: 80, outras: 15, total: 260 },
        inclusao: {
            escola_publica: 120,
            baixa_renda: 60,
            ppi: 95,
            quilombola: 2,
            pcd_cota: 8,
            ampla_concorrencia: 140
        }
    };
    client.setQueryData(
        courseIndicatorsQueryOptions(course.id, matrix.degree, matrix.modality).queryKey,
        {
            ...emptyIndicators(course.id),
            latest_metrics: previewMetrics,
            historical_metrics: [previewMetrics]
        }
    );

    const router = createRouter({
        routeTree: createRootRoute({
            component: () => (
                <QueryClientProvider client={client}>
                    <CourseSummary course={course} entrySemester="2026.2" />
                </QueryClientProvider>
            )
        }),
        history: createMemoryHistory({ initialEntries: ['/'] })
    });
    await router.load();
    const page = dom.testing.render(<RouterProvider router={router} />);
    const statsTrigger = await page.findByRole('button', { name: /Estatísticas do curso/ });
    expect(statsTrigger.textContent).toContain('DPO 2025 (preliminar)');
    expect(statsTrigger.textContent).toContain('Aprovação nas matérias 79,6%');

    dom.testing.fireEvent.click(statsTrigger);
    await dom.testing.waitFor(() =>
        expect(page.getByText('Estatísticas e indicadores do curso')).toBeDefined()
    );
    const dialogText = page.container.ownerDocument.body.textContent ?? '';
    expect(dialogText).toContain('Prévia / Preliminar · Ed. 2026');
    expect(dialogText).toContain('Rendimento oficial nas disciplinas (2025)');
    expect(dialogText).toContain('Vias de ingresso (2025)');
    expect(dialogText).toContain('Inclusão, PcD e pesquisa (2025)');
    expect(dialogText).toContain('Estudantes PcD: 14');
    expect(dialogText).toContain('Bolsas de pesquisa: 42');
});
