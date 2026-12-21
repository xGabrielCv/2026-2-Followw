/** Aplica o que o painel define sobre a entrada: proporção padrão e página inicial. */
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { AppConfig } from '#/queries/app-config';
import type { UserProfile } from '#/queries/me';

import { saveDefaultScales } from '#/lib/scale';
import { appConfigQueryOptions } from '#/queries/app-config';
import { apiClient } from '#/queries/client.ts';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { ssrRequest } from '#/queries/ssr';

export type EntryPage = NonNullable<AppConfig['entry']>['logged_page'];

const OPENED = 'followw:opened';

/** Marca a aba atual como já aberta; navegar depois até o Início continua valendo. */
export function markOpened(): void {
    try {
        sessionStorage.setItem(OPENED, '1');
    } catch {}
}

/** Só antes da primeira tela aberta na aba atual. */
export function isFirstOpen(): boolean {
    try {
        return !sessionStorage.getItem(OPENED);
    } catch {
        return false;
    }
}

export function resolveEntryPage(
    config: Pick<AppConfig, 'entry'> | undefined,
    user: UserProfile | null | undefined
): EntryPage | undefined {
    const page = user ? config?.entry?.logged_page : config?.entry?.anonymous_page;
    return page && page !== '/' ? page : undefined;
}

/**
 * No servidor não há `sessionStorage` para saber se a aba já foi aberta. Só uma navegação nova conta:
 * recarregar a página fica no Início, e o service worker baixa o HTML do Início para o modo offline.
 */
export function startsNavigation(headers: Pick<Headers, 'get'>): boolean {
    const mode = headers.get('sec-fetch-mode');
    if (mode && mode !== 'navigate') return false;
    return !/max-age=0|no-cache/i.test(headers.get('cache-control') ?? '');
}

/** Resolve o destino inicial antes de renderizar o Início (SSR e primeira abertura no cliente). */
export async function resolveEntryRedirect({
    queryClient,
    pathname,
    searchStr,
    preload
}: {
    queryClient: QueryClient;
    pathname: string;
    searchStr: string;
    preload?: boolean;
}): Promise<EntryPage | undefined> {
    if (preload || pathname !== '/' || searchStr) return undefined;

    const isServer = typeof window === 'undefined';
    if (!isServer) {
        if (!isFirstOpen()) return undefined;
        markOpened();
    }

    try {
        const ssr = isServer ? await ssrRequest() : null;
        if (ssr && !startsNavigation(ssr.getRequest().headers)) return undefined;
        const configPromise = isServer
            ? loadQuery(queryClient, appConfigQueryOptions).catch(() => undefined)
            : Promise.resolve(queryClient.getQueryData<AppConfig>(appConfigQueryOptions.queryKey))
                  .then(async (cached) => cached ?? (await apiClient.GET('/public/config')).data)
                  .catch(() => undefined);
        const userPromise = loadQuery(queryClient, meQueryOptions).catch(() => null);
        const [config, user] = await Promise.all([configPromise, userPromise]);
        return resolveEntryPage(config, user);
    } catch {
        return undefined;
    }
}

export function useEntry(): void {
    const { data: config } = useQuery(appConfigQueryOptions);
    const scaleAuto = config?.entry?.ui_scale_auto;
    const scaleMobile = config?.entry?.ui_scale_mobile;
    const scaleDesktop = config?.entry?.ui_scale_desktop;

    // Se o servidor já redirecionou `/` -> `/mais`, a aba é marcada aqui para o clique em Início funcionar.
    useEffect(() => {
        markOpened();
    }, []);

    useEffect(() => {
        if (scaleAuto !== undefined && scaleMobile !== undefined && scaleDesktop !== undefined) {
            saveDefaultScales({ auto: scaleAuto, mobile: scaleMobile, desktop: scaleDesktop });
        }
    }, [scaleAuto, scaleMobile, scaleDesktop]);
}
