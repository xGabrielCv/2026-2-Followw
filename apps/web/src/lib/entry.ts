/** Aplica o que o painel define sobre a entrada: proporção padrão e página inicial. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { saveDefaultScales } from '#/lib/scale';
import { appConfigQueryOptions } from '#/queries/app-config';
import { apiClient } from '#/queries/client.ts';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

const OPENED = 'followw:opened';

/** Só na primeira tela de cada vez que o app é aberto; navegar até o Início continua valendo. */
function firstOpen(): boolean {
    try {
        if (sessionStorage.getItem(OPENED)) return false;
        sessionStorage.setItem(OPENED, '1');
        return true;
    } catch {
        return false;
    }
}

export function useEntry(): void {
    const router = useRouter();
    const queryClient = useQueryClient();
    const { data: config } = useQuery(appConfigQueryOptions);
    const scaleAuto = config?.entry?.ui_scale_auto;
    const scaleMobile = config?.entry?.ui_scale_mobile;
    const scaleDesktop = config?.entry?.ui_scale_desktop;

    useEffect(() => {
        if (scaleAuto !== undefined && scaleMobile !== undefined && scaleDesktop !== undefined) {
            saveDefaultScales({ auto: scaleAuto, mobile: scaleMobile, desktop: scaleDesktop });
        }
    }, [scaleAuto, scaleMobile, scaleDesktop]);

    useEffect(() => {
        const { pathname, searchStr } = router.state.location;
        if (!firstOpen() || pathname !== '/' || searchStr) return;
        void (async () => {
            // direto, sem o cache: a restauração do cache cancela consultas em andamento
            const [{ data }, user] = await Promise.all([
                apiClient.GET('/public/config'),
                loadQuery(queryClient, meQueryOptions)
            ]);
            const page = user ? data?.entry?.logged_page : data?.entry?.anonymous_page;
            // quem já saiu da primeira tela não é puxado de volta
            if (page && page !== '/' && router.state.location.pathname === '/')
                await router.navigate({ to: page, replace: true });
        })().catch(() => undefined);
    }, [router, queryClient]);
}
