import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'bun:test';

import { TOOLS, ToolDialogBody } from '#/components/tools/ToolDialog';
import { Dialog } from '#/components/ui/dialog';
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
            fluxo: true,
            estatisticas: true,
            simulador_ira: true,
            notas_pas: true,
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
            Planejamento: ['simulador', 'fluxo', 'estatisticas', 'simulador_ira', 'notas_pas'],
            Comunidade: [
                'grupos',
                'avaliacoes',
                'materiais',
                'comunidade',
                'achados',
                'guias',
                'estagios',
                'mural_unb'
            ],
            Ferramentas: ['automatricula', 'monitor'],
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

    test('mostra só o Monitor de vagas em Ferramentas por padrão', async () => {
        const view = await renderMais(baseConfig());
        expect(view.getByText('Achados e perdidos')).toBeTruthy();
        expect(view.getByRole('link', { name: /Mural UnB/ })).toBeTruthy();
        expect(view.queryByText('Automatrícula UnB')).toBeNull();
        expect(view.getByRole('button', { name: /Monitor de vagas \(Telegram\)/ })).toBeTruthy();
    });

    test('diálogo do Monitor omite "Em breve", explica baixa carga na UnB e libera Telegram e GitHub quando há link', () => {
        const withoutLink = dom.testing.render(
            <Dialog open>
                <ToolDialogBody
                    tool={{ ...TOOLS.monitor, href: null, githubHref: null }}
                    onClose={() => {}}
                />
            </Dialog>
        );
        expect(withoutLink.queryByText(/Em breve/i)).toBeNull();
        expect(withoutLink.getByText(/Sem sobrecarga para a UnB/i)).toBeTruthy();
        expect(withoutLink.getByText(/única consulta compartilhada/i)).toBeTruthy();
        expect(withoutLink.getByText(/apagar_dados/)).toBeTruthy();
        const openBtn = withoutLink.getByRole('button', { name: 'Abrir no Telegram' });
        expect(openBtn.hasAttribute('disabled')).toBe(true);
        const githubBtn = withoutLink.getByRole('button', { name: 'Ver projeto no GitHub' });
        expect(githubBtn.hasAttribute('disabled')).toBe(true);
        dom.testing.cleanup();

        const withLink = dom.testing.render(
            <Dialog open>
                <ToolDialogBody
                    tool={{
                        ...TOOLS.monitor,
                        href: 'https://t.me/followw_monitor_bot',
                        githubHref: 'https://github.com/xGabrielCv/monitor-vagas-unb'
                    }}
                    onClose={() => {}}
                />
            </Dialog>
        );
        const link = withLink.getByRole('link', { name: /Abrir no Telegram/ });
        expect(link.getAttribute('href')).toBe('https://t.me/followw_monitor_bot');
        const githubLink = withLink.getByRole('link', { name: 'Ver projeto no GitHub' });
        expect(githubLink.getAttribute('href')).toBe(
            'https://github.com/xGabrielCv/monitor-vagas-unb'
        );
    });
});
