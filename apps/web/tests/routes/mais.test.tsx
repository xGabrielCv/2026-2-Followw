import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'bun:test';

import { appConfigQueryOptions, type AppConfig } from '#/queries/app-config';
import { meQueryOptions } from '#/queries/me';
import { Route } from '#/routes/_app/mais';

import { useDom } from '../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
});

function baseConfig(overrides?: Partial<AppConfig>): AppConfig {
    return {
        flags: {
            materials: true,
            forum: true,
            reviews: true,
            groups: true,
            tutorials: true,
            reports: true,
            telemetry: false,
            current_plan: false
        },
        menu: {
            simulador: true,
            faltas: true,
            formatura: true,
            equivalencias: true,
            fluxo: true,
            estatisticas: true,
            simulador_ira: true,
            notas_pas: true,
            simulador_pas: true,
            comparar_cursos: true,
            grupos: true,
            avaliacoes: true,
            materiais: true,
            comunidade: true,
            achados: true,
            guias: true,
            estagios: true,
            mural_unb: true,
            suporte: true,
            contribua: true,
            automatricula: false,
            monitor: true
        },
        menu_order: {
            Planejamento: [
                'simulador',
                'faltas',
                'formatura',
                'fluxo',
                'estatisticas',
                'equivalencias'
            ],
            Comunidade: [
                'grupos',
                'avaliacoes',
                'materiais',
                'comunidade',
                'estagios',
                'mural_unb',
                'guias',
                'achados'
            ],
            Ferramentas: [
                'monitor',
                'simulador_pas',
                'comparar_cursos',
                'simulador_ira',
                'automatricula'
            ],
            Ajuda: ['suporte', 'contribua']
        },
        links: {
            automatricula: 'https://github.com/xGabrielCv/Auto-Matricula-SIGAA-UnB',
            monitor: '',
            monitor_github: null
        },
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
            post_semester_enabled: false,
            post_semester_title: '',
            post_semester_message: '',
            target_semester: 'auto',
            trigger_id: ''
        },
        ...overrides
    };
}

async function renderMais(config: AppConfig) {
    const client = new QueryClient({
        defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } }
    });
    client.setQueryData(meQueryOptions.queryKey, null);
    client.setQueryData(appConfigQueryOptions.queryKey, config);

    const Page = Route.options.component;
    if (!Page) throw new Error('Componente da rota /mais ausente');

    const root = createRootRoute();
    const mais = createRoute({
        getParentRoute: () => root,
        path: 'mais',
        component: Page
    });
    const router = createRouter({
        routeTree: root.addChildren([mais]),
        history: createMemoryHistory({ initialEntries: ['/mais'] }),
        isServer: false,
        origin: 'http://localhost'
    });
    await router.load();
    return dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    );
}

describe('aba Mais e ferramentas', () => {
    test('oculta a seção inteira quando todos os cartões dela estão desativados', async () => {
        const config = baseConfig({
            menu: {
                ...baseConfig().menu,
                grupos: false,
                avaliacoes: false,
                materiais: false,
                comunidade: false,
                achados: false,
                guias: false,
                estagios: false,
                mural_unb: false
            }
        });
        const view = await renderMais(config);
        expect(view.queryByRole('heading', { name: 'Comunidade' })).toBeNull();
        expect(view.queryByRole('navigation', { name: 'Comunidade' })).toBeNull();
        expect(view.getByRole('heading', { name: 'Planejamento' })).toBeTruthy();
        expect(view.getByRole('heading', { name: 'Ferramentas' })).toBeTruthy();
        expect(view.getByRole('heading', { name: 'Ajuda' })).toBeTruthy();
    });

    test('com todos os cartões ocultos, avisa em vez de deixar a tela em branco', async () => {
        const menu = Object.fromEntries(
            Object.keys(baseConfig().menu).map((key) => [key, false])
        ) as AppConfig['menu'];
        const vazio = await renderMais(baseConfig({ menu }));
        expect(vazio.getByText('Nenhum cartão disponível no momento.')).toBeTruthy();
        vazio.unmount();

        const normal = await renderMais(baseConfig());
        expect(normal.queryByText('Nenhum cartão disponível no momento.')).toBeNull();
    });

    test('exibe em Ferramentas a ordem padrão Monitor, Simulador do PAS e Comparador', async () => {
        const view = await renderMais(baseConfig());
        expect(view.getByText('Achados e perdidos')).toBeTruthy();
        expect(view.getByRole('link', { name: /Mural UnB/ })).toBeTruthy();
        expect(view.queryByText('Automatrícula UnB')).toBeNull();
        const ferramentasNav = view.getByRole('navigation', { name: 'Ferramentas' });
        const titles = [...ferramentasNav.querySelectorAll('a')].map(
            (a) => a.getAttribute('href') ?? ''
        );
        expect(titles).toEqual([
            '/monitor-de-vagas',
            '/simulador-pas',
            '/comparar-cursos',
            '/login'
        ]);
        const navigations = ['Planejamento', 'Comunidade', 'Ferramentas', 'Ajuda'].map(
            (name) => view.getByRole('navigation', { name }).children.length
        );
        expect(navigations).toEqual([6, 8, 4, 2]);
    });

    test('move cartão entre abas compatíveis sem duplicar na origem', async () => {
        const cfg = baseConfig({
            menu_order: {
                Planejamento: ['fluxo', 'estatisticas', 'simulador_ira', 'notas_pas'],
                Comunidade: ['simulador', 'grupos', 'avaliacoes'],
                Ferramentas: ['monitor', 'simulador_pas', 'comparar_cursos', 'automatricula'],
                Ajuda: ['suporte', 'contribua']
            }
        });
        const view = await renderMais(cfg);
        const planejamento = view.getByRole('navigation', { name: 'Planejamento' });
        const comunidade = view.getByRole('navigation', { name: 'Comunidade' });
        expect(planejamento.textContent).not.toContain('Simulador de grades');
        expect(comunidade.textContent).toContain('Simulador de grades');
    });
});
