import type { ReactNode } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test } from 'bun:test';

import { GroupsContent } from '#/components/community/GroupsDialog';
import { ReportForm } from '#/components/community/ReportButton';
import { ReviewPanel } from '#/components/community/ReviewDialog';
import { appConfigQueryOptions } from '#/queries/app-config';
import { classroomGroupsQueryOptions } from '#/queries/groups';
import { meQueryOptions } from '#/queries/me';

import { useDom } from '../../helpers/dom';
import { userProfile } from '../../helpers/profile';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const classroom = { code: 'FGA0211', number: '01', semester: '2026.2' };

function render(flags: Record<string, boolean>, content: ReactNode) {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, { flags } as never);
    client.setQueryData(meQueryOptions.queryKey, userProfile());
    client.setQueryData(classroomGroupsQueryOptions(classroom).queryKey, { groups: [] } as never);
    return dom.testing.render(<QueryClientProvider client={client}>{content}</QueryClientProvider>);
}

test('pausado no painel, o aviso aparece no lugar do botão e não depois de escrever', () => {
    const open = render({ groups: true }, <GroupsContent classroom={classroom} />);
    expect(open.getByRole('button', { name: /Cadastrar grupo/ })).toBeDefined();
    expect(open.queryByText(/pausad/)).toBeNull();
    dom.testing.cleanup();

    const groups = render({ groups: false }, <GroupsContent classroom={classroom} />);
    expect(groups.queryByRole('button', { name: /Cadastrar grupo/ })).toBeNull();
    expect(groups.getByText(/cadastro de grupos está pausado/)).toBeDefined();
    dom.testing.cleanup();

    const report = render(
        { reports: false },
        <ReportForm target="review" id="a" onDone={() => {}} support={<p>Abrir chamado</p>} />
    );
    expect(report.queryByRole('button', { name: 'Enviar pedido' })).toBeNull();
    expect(report.getByText(/denúncias estão pausadas/)).toBeDefined();
    expect(report.getByText('Abrir chamado')).toBeDefined();
});

const review = (
    <ReviewPanel professors={[{ siape: 111, name: 'DOCENTE SINTÉTICO' }]} onDone={() => {}} />
);
const report = <ReportForm target="review" id="a" onDone={() => {}} />;

/** A tela aberta com o que o aparelho guardou da última visita, e a resposta nova do servidor. */
function open(content: ReactNode) {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } }
    });
    const answer = (flags: Record<string, boolean>) =>
        client.setQueryData(appConfigQueryOptions.queryKey, { flags } as never);
    answer({});
    const page = dom.testing.render(
        <QueryClientProvider client={client}>{content}</QueryClientProvider>
    );
    return {
        page,
        answer: (flags: Record<string, boolean>) =>
            dom.testing.act(async () => {
                answer(flags);
                await new Promise((resolve) => setTimeout(resolve));
            })
    };
}

test.each([
    ['avaliação', review, 'reviews', 'Enviar avaliação', /avaliações estão pausadas/],
    ['denúncia', report, 'reports', 'Enviar pedido', /denúncias estão pausadas/]
])(
    'na %s, a pausa que o aparelho ainda não sabia aparece ao chegar',
    async (_, content, flag, send, text) => {
        const { page, answer } = open(content);
        expect(page.getByRole('button', { name: send })).toBeDefined();
        await answer({ [flag]: false });
        expect(page.getByText(text)).toBeDefined();
        expect(page.queryByRole('button', { name: send })).toBeNull();
        await answer({ [flag]: true });
        expect(page.queryByText(text)).toBeNull();
        expect(page.getByRole('button', { name: send })).toBeDefined();
    }
);

test.each([
    ['avaliação', review, 'reviews', 'Comentário (opcional)', 'Enviar avaliação'],
    ['denúncia', report, 'reports', 'Explique (opcional)', 'Enviar pedido']
])(
    'na %s, a pausa no meio tira o envio e mantém o que foi escrito',
    async (_, content, flag, field, send) => {
        const { page, answer } = open(content);
        dom.testing.fireEvent.input(page.getByLabelText(field), {
            target: { value: 'Meu texto.' }
        });
        await answer({ [flag]: false });
        expect(page.getByLabelText(field)).toHaveProperty('value', 'Meu texto.');
        expect(page.getByLabelText(field).closest('fieldset')?.disabled ?? false).toBe(false);
        expect(page.getAllByText(/estão pausadas/).length).toBeGreaterThan(0);
        const button = page.queryByRole('button', { name: send }) as HTMLButtonElement | null;
        expect(button?.disabled ?? true).toBe(true);
        await answer({ [flag]: true });
        expect(page.getByLabelText(field)).toHaveProperty('value', 'Meu texto.');
        expect(page.getByRole('button', { name: send })).toHaveProperty('disabled', false);
    }
);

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
