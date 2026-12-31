import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { afterEach, expect, test } from 'bun:test';

import { GroupsContent } from '#/components/community/GroupsDialog';
import { ProfessorReviewsSection } from '#/components/community/ProfessorReviewsSection';
import { ReportForm } from '#/components/community/ReportButton';
import { appConfigQueryOptions } from '#/queries/app-config';
import { classroomGroupsQueryOptions } from '#/queries/groups';
import { meQueryOptions } from '#/queries/me';
import { professorReviewsQueryOptions } from '#/queries/reviews';

import { useDom } from '../../helpers/dom';
import { userProfile } from '../../helpers/profile';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const classroom = { code: 'FGA0211', number: '01', semester: '2026.2' };

async function render(flags: Record<string, boolean>, content: ReactNode) {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, { flags } as never);
    client.setQueryData(meQueryOptions.queryKey, userProfile());
    client.setQueryData(classroomGroupsQueryOptions(classroom).queryKey, { groups: [] } as never);
    client.setQueryData(professorReviewsQueryOptions(111).queryKey, {
        total: 0,
        page: 1,
        page_size: 20,
        summary: null,
        reviews: []
    } as never);
    const router = createRouter({
        routeTree: createRootRoute({ component: () => content }),
        history: createMemoryHistory()
    });
    await router.load();
    return dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterProvider router={router} />
        </QueryClientProvider>
    );
}

test('pausado no painel, o aviso aparece no lugar do botão e não depois de escrever', async () => {
    const reviews = <ProfessorReviewsSection siape={111} name="TIAGO" />;
    const open = await render({ reviews: true }, reviews);
    expect(open.getByRole('button', { name: 'Avaliar' })).toBeDefined();
    expect(open.queryByText(/pausad/)).toBeNull();
    dom.testing.cleanup();

    const paused = await render({ reviews: false }, reviews);
    expect(paused.queryByRole('button', { name: 'Avaliar' })).toBeNull();
    expect(paused.getByText(/Novas avaliações estão pausadas/)).toBeDefined();
    dom.testing.cleanup();

    const groups = await render({ groups: false }, <GroupsContent classroom={classroom} />);
    expect(groups.queryByRole('button', { name: /Cadastrar grupo/ })).toBeNull();
    expect(groups.getByText(/cadastro de grupos está pausado/)).toBeDefined();
    dom.testing.cleanup();

    const report = await render(
        { reports: false },
        <ReportForm target="review" id="a" onDone={() => {}} support={<p>Abrir chamado</p>} />
    );
    expect(report.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
    expect(report.getByText(/denúncias estão pausadas/)).toBeDefined();
    expect(report.getByText('Abrir chamado')).toBeDefined();
});

test('cada pausa da tela existe no servidor com o mesmo nome', async () => {
    const read = (path: string) => Bun.file(`${import.meta.dir}/../../../${path}`).text();
    const [server, notice] = await Promise.all([
        read('../api/api/flags.py'),
        read('src/components/community/PausedNotice.tsx')
    ]);
    const features = [...notice.matchAll(/^ {4}([a-z_]+): '/gm)].map(([, name]) => name);
    expect(features).toHaveLength(7);
    for (const feature of features) expect(server).toContain(`    "${feature}": "`);
});
