import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';

import { appConfigQueryOptions } from '#/queries/app-config';

import { useDom } from '../../helpers/dom';

const dom = useDom();

/** O `useWrappedOpen` lê as chaves do painel: aqui cada uma é ligada e desligada em separado. */
function aberto(flags: Record<string, boolean>, entry: Record<string, string> = {}) {
    return import('#/lib/wrapped/use-wrapped-open').then(({ useWrappedOpen }) => {
        const client = new QueryClient();
        client.setQueryData(appConfigQueryOptions.queryKey, {
            menu: {},
            links: { automatricula: null, monitor: null },
            flags,
            entry,
            calendar: {}
        });
        const wrapper = ({ children }: { children: ReactNode }) =>
            createElement(QueryClientProvider, { client }, children);
        return dom.testing.renderHook(() => useWrappedOpen(), { wrapper }).result.current;
    });
}

describe('Wrapped: chaves do painel', () => {
    test('com tudo no padrão o Wrapped está aberto', async () => {
        expect(await aberto({})).toBe(true);
    });

    test('chave geral desligada esconde tudo', async () => {
        expect(await aberto({ wrapped: false })).toBe(false);
    });

    test('cartão desligado deixa de oferecer o Wrapped atual, mesmo com a chave geral ligada', async () => {
        expect(await aberto({ wrapped: true, wrapped_home_card: false })).toBe(false);
    });

    test('o item de Conta é independente do cartão', async () => {
        const { useAppConfig } = await import('#/queries/app-config');
        const client = new QueryClient();
        client.setQueryData(appConfigQueryOptions.queryKey, {
            menu: {},
            links: { automatricula: null, monitor: null },
            flags: { wrapped_home_card: false, wrapped_account: true },
            calendar: {}
        });
        const wrapper = ({ children }: { children: ReactNode }) =>
            createElement(QueryClientProvider, { client }, children);
        const { result } = dom.testing.renderHook(() => useAppConfig(), { wrapper });
        expect(result.current.wrappedCard).toBe(false);
        expect(result.current.wrappedAccount).toBe(true);
    });

    test('data de abertura no futuro mantém fechado', async () => {
        expect(await aberto({}, { wrapped_opens: '2999-01-01' })).toBe(false);
    });
});
