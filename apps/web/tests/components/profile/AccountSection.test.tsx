import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
    RouterProvider,
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter
} from '@tanstack/react-router';
import { afterEach, describe, expect, test } from 'bun:test';

import type { AccountGroup } from '#/lib/account-menu';
import type { UserProfile } from '#/queries/me';

import { DEFAULT_ACCOUNT_MENU, isAccountSlug } from '#/lib/account-menu';
import { appConfigQueryOptions } from '#/queries/app-config';
import { linkStateQueryOptions } from '#/queries/auth';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { meQueryOptions } from '#/queries/me';

import { useBaseUi } from '../../helpers/base-ui';
import { useDom } from '../../helpers/dom';

const dom = useDom();
useBaseUi();

const user: UserProfile = {
    name: 'Nome Discente',
    registration: '202600001',
    photo: null,
    bio: null,
    unit: null,
    course: { id: 42, name: 'Curso Teste', shift: null },
    entry_semester: null,
    integralization: null,
    workload: null,
    period_max_workload: null,
    ira: null,
    mp: null,
    level: 'Graduação'
};

const RECAP = {
    mode: 'always',
    month: 'auto',
    history: true,
    history_months: 12,
    home_card: true,
    days_before: 5,
    days_after: 5
};

interface Setup {
    account?: AccountGroup[];
    flags?: Record<string, boolean>;
    recap?: Record<string, unknown>;
    whats_new?: unknown;
    config?: boolean;
    course?: boolean;
    switchable?: boolean;
    path?: string;
}

async function open({
    account,
    flags = {},
    recap = {},
    whats_new = null,
    config = true,
    course = true,
    switchable = false,
    path = '/perfil'
}: Setup = {}) {
    const { AccountSection } = await import('#/components/profile/AccountSection');
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } }
    });
    if (config)
        client.setQueryData(appConfigQueryOptions.queryKey, {
            account,
            flags: { wrapped: true, ...flags },
            recap: { ...RECAP, ...recap },
            whats_new
        } as never);
    client.setQueryData(meQueryOptions.queryKey, user);
    client.setQueryData(allClassroomsQueryOptions.queryKey, []);
    client.setQueryData(linkStateQueryOptions.queryKey, { switchable });
    const root = createRootRoute();
    const perfil = createRoute({
        getParentRoute: () => root,
        path: '/perfil',
        validateSearch: (search: Record<string, unknown>) =>
            isAccountSlug(search.conta) ? { conta: search.conta } : {},
        component: function Perfil() {
            const { conta } = perfil.useSearch();
            return (
                <AccountSection user={course ? user : { ...user, course: null }} opened={conta} />
            );
        }
    });
    const history = createMemoryHistory({ initialEntries: ['/', path], initialIndex: 1 });
    const router = createRouter({ routeTree: root.addChildren([perfil]), history });
    await router.load();
    const view = dom.testing.render(
        <QueryClientProvider client={client}>
            <RouterProvider router={router as never} />
        </QueryClientProvider>
    );
    await dom.testing.waitFor(() => view.getByRole('region', { name: 'Conta', hidden: true }));
    const rows = () =>
        [...view.getByRole('region', { name: 'Conta', hidden: true }).querySelectorAll('button')]
            .filter((button) => button.id !== '' || button.getAttribute('aria-labelledby'))
            .map((button) => {
                const id = button.getAttribute('aria-labelledby') ?? '';
                return document.getElementById(id)?.textContent ?? '';
            });
    return { view, rows, history };
}

const realFetch = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = realFetch;
    onlineManager.setOnline(true);
});

const menu = (change: (groups: AccountGroup[]) => void) => {
    const groups = structuredClone(DEFAULT_ACCOUNT_MENU);
    change(groups);
    return groups;
};
const find = (groups: AccountGroup[], key: string) => {
    const group = groups.find((item) => item.key === key);
    if (!group) throw new Error(`sem o grupo ${key}`);
    return group;
};

describe('linhas da Conta', () => {
    test('os grupos na ordem padrão, com Desconectar por último e sem novidade vazia', async () => {
        const { view, rows } = await open();
        expect(rows()).toEqual([
            'Editar perfil',
            'Meu curso',
            'Documentos acadêmicos',
            'Retrospectivas',
            'Estatísticas acadêmicas',
            'Aparência e visualização',
            'Dados e privacidade',
            'Desconectar'
        ]);
        expect(view.container.textContent).toContain('Fluxo acadêmico e minhas notas');
    });

    test('ordem, nome, descrição e itens vêm do painel', async () => {
        const { view, rows } = await open({
            account: menu((groups) => {
                groups.reverse();
                find(groups, 'documents').label = 'Meus papéis';
                find(groups, 'appearance').description = 'Deixe do seu jeito';
                find(groups, 'statistics').items?.splice(1);
            })
        });
        expect(rows().at(0)).toBe('Dados e privacidade');
        expect(rows()).toContain('Meus papéis');
        expect(rows().at(-1)).toBe('Desconectar');
        expect(view.container.textContent).toContain('Deixe do seu jeito');
        expect(view.container.textContent).not.toContain('fonte dos dados');
    });

    test('Retrospectivas some sem nenhuma liberada, e volta com uma só', async () => {
        expect((await open({ flags: { wrapped: false } })).rows()).not.toContain('Retrospectivas');
        dom.testing.cleanup();
        const { view, rows } = await open({ flags: { wrapped: false, recap: true } });
        expect(rows()).toContain('Retrospectivas');
        expect(view.container.textContent).toContain('Recap do mês');
        expect(view.container.textContent).not.toContain('Wrapped');
    });

    test('antes de a configuração chegar, guarda o lugar sem nada para tocar', async () => {
        globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof globalThis.fetch;
        const { view, rows } = await open({ config: false });
        expect(rows()).toEqual([]);
        expect(view.container.textContent).toContain('Carregando as opções da conta...');
    });

    test('sem internet e sem configuração salva, mostra o padrão sem prometer retrospectiva', async () => {
        onlineManager.setOnline(false);
        const { rows } = await open({ config: false });
        expect(rows()).not.toContain('Retrospectivas');
        expect(rows()).toContain('Documentos acadêmicos');
        expect(rows().at(-1)).toBe('Desconectar');
    });

    test('se a configuração falhar, a Conta aparece com o padrão', async () => {
        globalThis.fetch = (() =>
            Promise.reject(new TypeError('falhou'))) as unknown as typeof globalThis.fetch;
        const { rows } = await open({ config: false });
        await dom.testing.waitFor(() => expect(rows()).toContain('Documentos acadêmicos'), {
            timeout: 4_000
        });
        expect(rows()).not.toContain('Retrospectivas');
    });

    test('"só enquanto estiver aberto" esconde a retrospectiva fora das datas', async () => {
        const account = menu((groups) => {
            for (const item of find(groups, 'recaps').items ?? []) item.when = 'open';
        });
        const flags = { wrapped: false, recap: true };
        const closed = { mode: 'dates', periods: [] };
        expect((await open({ account, flags, recap: closed })).rows()).not.toContain(
            'Retrospectivas'
        );
        dom.testing.cleanup();
        expect((await open({ account, flags })).rows()).toContain('Retrospectivas');
        dom.testing.cleanup();
        // sem a opção, os meses anteriores continuam disponíveis fora das datas
        expect((await open({ flags, recap: closed })).rows()).toContain('Retrospectivas');
    });

    test('troca de vínculo entra no resumo só de quem tem mais de um', async () => {
        const flags = { multiple_links: true };
        expect((await open({ flags })).view.container.textContent).not.toContain('vínculo');
        dom.testing.cleanup();
        expect((await open({ flags, switchable: true })).view.container.textContent).toContain(
            'troca de vínculo'
        );
    });

    test('sem curso, não oferece o fluxo', async () => {
        const { view } = await open({ course: false });
        expect(view.container.textContent).toContain('Minhas notas');
        expect(view.container.textContent).not.toContain('Fluxo acadêmico');
    });
});

// compara um booleano: numa falha, imprimir a janela inteira levaria mais de um minuto
const isOpen = () => document.querySelector('[role=dialog]') !== null;

describe('janela de um grupo', () => {
    test('abre pela linha, guarda no endereço e Concluir volta', async () => {
        const { view, history } = await open();
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'Documentos acadêmicos' }));
        const dialog = await view.findByRole('dialog', { name: 'Documentos acadêmicos' });
        expect(history.location.href).toBe('/perfil?conta=documentos');
        expect(dialog.textContent).toContain('Carteirinha estudantil');
        expect(dialog.textContent).not.toContain('Minhas notas');
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'Concluir' }));
        await dom.testing.waitFor(() => expect(isOpen()).toBe(false));
        expect(history.location.href).toBe('/perfil');
        expect(history.length).toBe(3);
    });

    test('pelo endereço já abre, e fechar não sai do Perfil', async () => {
        const { view, history } = await open({ path: '/perfil?conta=dados' });
        const dialog = await view.findByRole('dialog', { name: 'Dados e privacidade' });
        expect(dialog.querySelector('a[href="/perfil/dados"]')?.textContent).toContain(
            'Uso de dados'
        );
        dom.testing.fireEvent.click(view.getByRole('button', { name: 'Concluir' }));
        await dom.testing.waitFor(() => expect(isOpen()).toBe(false));
        expect(history.location.href).toBe('/perfil');
    });

    test('grupo escondido pelo painel não abre pelo endereço', async () => {
        await open({
            account: menu((groups) => groups.splice(3, 1)),
            path: '/perfil?conta=retrospectivas'
        });
        expect(isOpen()).toBe(false);
    });
});
