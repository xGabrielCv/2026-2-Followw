import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { BottomNavigation, isDoubleTap } from '#/components/BottomNavigation';

async function renderNavigation(pathname: string) {
    const rootRoute = createRootRoute({ component: BottomNavigation });
    const routeTree = rootRoute.addChildren(
        ['/', '/turmas', '/turmas/$id', '/ru', '/buscar', '/calendario', '/perfil'].map((path) =>
            createRoute({ getParentRoute: () => rootRoute, path })
        )
    );
    const router = createRouter({
        routeTree,
        history: createMemoryHistory({ initialEntries: [pathname] }),
        trailingSlash: 'preserve'
    });
    await router.load();

    return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe('BottomNavigation', () => {
    test('oferece apenas ícones com destinos e nomes acessíveis', async () => {
        const markup = await renderNavigation('/');
        const links = [...markup.matchAll(/<a\b([^>]*)>([^]*?)<\/a>/g)].map(
            ([, attributes, content]) => ({
                href: attributes.match(/href="([^"]*)"/)?.[1],
                label: attributes.match(/aria-label="([^"]*)"/)?.[1],
                role: attributes.match(/role="([^"]*)"/)?.[1],
                text: content.replace(/<[^>]*>/g, '').trim()
            })
        );

        expect(links).toEqual([
            { href: '/', label: 'Início', role: undefined, text: '' },
            { href: '/turmas', label: 'Turmas', role: undefined, text: '' },
            { href: '/ru', label: 'RU', role: undefined, text: '' },
            { href: '/buscar', label: 'Buscar', role: undefined, text: '' },
            { href: '/calendario', label: 'Calendário', role: undefined, text: '' },
            { href: '/mais', label: 'Mais opções', role: undefined, text: '' },
            { href: '/perfil', label: 'Perfil', role: undefined, text: '' }
        ]);
    });

    test.each([
        ['/', 'Início'],
        ['/turmas', 'Turmas'],
        ['/turmas/', 'Turmas'],
        ['/turmas/123', 'Turmas'],
        ['/turmas/123/', 'Turmas'],
        ['/ru', 'RU'],
        ['/ru/', 'RU'],
        ['/buscar', 'Buscar'],
        ['/buscar/', 'Buscar'],
        ['/calendario', 'Calendário'],
        ['/mais', 'Mais opções'],
        ['/grupos', 'Mais opções'],
        ['/avaliacoes', 'Mais opções'],
        ['/professores/1000001', 'Mais opções'],
        ['/perfil', 'Perfil'],
        ['/perfil/', 'Perfil']
    ])('indica apenas a página atual em %s', async (pathname, label) => {
        const markup = await renderNavigation(pathname);
        const activeLabels = [...markup.matchAll(/<a\b([^>]*)>/g)]
            .filter(([, attributes]) => attributes.includes('aria-current="page"'))
            .map(([, attributes]) => attributes.match(/aria-label="([^"]*)"/)?.[1]);

        expect(activeLabels).toEqual([label]);
    });

    test('toda tela aberta pela aba Mais mantém a aba marcada', async () => {
        const source = await Bun.file(
            new URL('../../src/routes/_app/mais.tsx', import.meta.url)
        ).text();
        const pages = new Set(
            [...source.matchAll(/to: '(\/[^']*)'/g)]
                .map(([, to]) => to.replace('$id', '42'))
                .filter((to) => to !== '/login' && !to.startsWith('/perfil'))
        );
        expect(pages.size).toBeGreaterThan(15);
        for (const page of pages) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- cada página usa o mesmo roteador, uma por vez
            const active = (await renderNavigation(page)).match(
                /<a\b[^>]*aria-current="page"[^>]*>/
            );
            expect([page, active?.[0].includes('Mais opções')]).toEqual([page, true]);
        }
    });

    test('reconhece dois toques rápidos como toque duplo', () => {
        expect(isDoubleTap(null, 1000)).toBe(false);
        expect(isDoubleTap(1000, 1300)).toBe(true);
        expect(isDoubleTap(1000, 1500)).toBe(false);
    });
});
