import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'bun:test';
import { useState } from 'react';

import {
    MuralCardDialogBody,
    resolveDestinations,
    type MuralCardKey
} from '#/components/mural/MuralPage';
import { Dialog } from '#/components/ui/dialog';
import { MURAL_CARDS } from '#/lib/mural-unb';
import { appConfigQueryOptions, type AppConfig } from '#/queries/app-config';
import { Route } from '#/routes/_app/mural-unb';

import { useDom } from '../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
});

function buildConfig(): AppConfig {
    const keys = Object.keys(MURAL_CARDS);
    const menu = Object.fromEntries([['mural_unb', true], ...keys.map((key) => [key, true])]);
    const unb_links = Object.fromEntries(
        keys.filter((key) => key !== 'unb_canais').map((key) => [key, `https://unb.br/${key}`])
    );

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
        menu,
        menu_order: { 'Mural UnB': keys },
        links: {
            automatricula: null,
            monitor: null,
            monitor_github: null
        },
        unb_links,
        unb_link_options: {
            unb_matricula: [
                {
                    label: 'Etapas e critérios na SAA',
                    url: 'https://saa.unb.br/matricula-em-disciplinas/'
                },
                {
                    label: 'Acessar SIGAA UnB',
                    url: 'https://sig.unb.br/sigaa'
                }
            ]
        },
        unb_channels: [
            {
                name: 'Reitoria UnB',
                description: 'WhatsApp · Comunicados institucionais.',
                url: 'https://whatsapp.com/channel/0029Vb6NvowGufIoo5vRZq15',
                source: 'https://noticias.unb.br/informes/8219-reitoria-lanca-canal-oficial-no-whatsapp'
            },
            {
                name: 'SAA · Administração Acadêmica',
                description: 'Instagram · Prazos e registros.',
                url: 'https://www.instagram.com/saa.unb/',
                source: 'https://saa.unb.br/'
            }
        ],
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
        }
    };
}

async function renderMuralPage(config: AppConfig = buildConfig()) {
    const client = new QueryClient({
        defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, config);

    const Page = Route.options.component;
    if (!Page) throw new Error('Componente da rota /mural-unb ausente');

    const root = createRootRoute();
    const mural = createRoute({
        getParentRoute: () => root,
        path: 'mural-unb',
        component: Page
    });
    const router = createRouter({
        routeTree: root.addChildren([mural]),
        history: createMemoryHistory({ initialEntries: ['/mural-unb'] }),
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

function renderDialog(selected: MuralCardKey, config: AppConfig = buildConfig()) {
    function Harness() {
        const [selectedDestinationUrl, setSelectedDestinationUrl] = useState<string | null>(null);
        const destinations = resolveDestinations(config, selected);
        const chosenDestination =
            destinations.length === 1
                ? destinations[0]
                : (destinations.find((item) => item.url.href === selectedDestinationUrl) ?? null);
        return (
            <Dialog open>
                <MuralCardDialogBody
                    selected={selected}
                    config={config}
                    destinations={destinations}
                    chosenDestination={chosenDestination}
                    onSelectDestination={setSelectedDestinationUrl}
                    onClose={() => {}}
                />
            </Dialog>
        );
    }
    return dom.testing.render(<Harness />);
}

describe('Mural UnB', () => {
    test('usa paleta variada de cores nos cartões e preserva ordem prioritária', async () => {
        const entries = Object.entries(MURAL_CARDS);
        expect(entries.length).toBeGreaterThanOrEqual(72);
        expect(entries[0][0]).toBe('unb_calouros');
        const tones = new Set(entries.map(([, card]) => card.tone));
        expect(tones.size).toBeGreaterThanOrEqual(14);
        for (let i = 1; i < entries.length; i += 1) {
            expect(entries[i][1].tone).not.toBe(entries[i - 1][1].tone);
        }

        const view = await renderMuralPage();
        expect(view.getByRole('button', { name: 'Boas-vindas aos calouros' })).toBeTruthy();
        expect(view.getByRole('button', { name: 'Portal SIGAA UnB' })).toBeTruthy();
        dom.testing.fireEvent.change(view.getByRole('searchbox', { name: 'Buscar no Mural UnB' }), {
            target: { value: 'noticias' }
        });
        expect(view.getByRole('button', { name: 'UnB Notícias' })).toBeTruthy();
        expect(view.queryByRole('button', { name: 'Passe Livre Estudantil' })).toBeNull();
    });

    test('fixa um cartão sem abrir o serviço e pode removê-lo dos fixados', async () => {
        const view = await renderMuralPage();
        const title = 'Boas-vindas aos calouros';
        const pin = view.getByRole('button', { name: 'Fixar ' + title });
        expect(pin.getAttribute('aria-pressed')).toBe('false');
        dom.testing.fireEvent.click(pin);
        expect(view.queryByRole('dialog')).toBeNull();
        const unpin = view.getByRole('button', { name: 'Desafixar ' + title });
        expect(unpin.getAttribute('aria-pressed')).toBe('true');
        dom.testing.fireEvent.click(unpin);
        expect(view.getByRole('button', { name: 'Fixar ' + title })).toBeTruthy();
    });

    test('cartão com um link abre destino direto no diálogo', () => {
        const view = renderDialog('unb_noticias');
        expect(view.container.textContent).toContain('unb.br');
        const action = view.getByRole('link', { name: /Abrir página externa/ });
        expect(action.getAttribute('href')).toBe('https://unb.br/unb_noticias');
    });

    test('cartão com múltiplos links exige escolha de um site externo antes de redirecionar', () => {
        const view = renderDialog('unb_matricula');

        const disabledBtn = view.getByRole('button', { name: /Abrir página externa/ });
        expect(disabledBtn.hasAttribute('disabled')).toBe(true);

        const options = view.getAllByRole('radio');
        expect(options).toHaveLength(2);
        expect(view.container.textContent).toContain('saa.unb.br');
        expect(view.container.textContent).toContain('sig.unb.br');

        dom.testing.fireEvent.click(options[1]);
        const action = view.getByRole('link', { name: /Abrir página externa/ });
        expect(action.getAttribute('href')).toBe('https://sig.unb.br/sigaa');

        dom.testing.fireEvent.click(options[0]);
        expect(action.getAttribute('href')).toBe('https://saa.unb.br/matricula-em-disciplinas/');
    });

    test('canais oficiais listam canal e fonte oficial em unb.br', () => {
        const view = renderDialog('unb_canais');
        expect(view.getAllByRole('link', { name: /Abrir canal/ })).toHaveLength(2);
        expect(view.getAllByRole('link', { name: /Fonte oficial/ })).toHaveLength(2);
    });
});
