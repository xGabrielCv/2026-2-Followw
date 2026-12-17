import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { components } from '#/queries/schema.gen';

import { setCustomSemesters } from '#/calendar';
import { api } from '#/queries/api';

export type AppConfig = components['schemas']['AppConfig'];
export type PublicBanner = components['schemas']['PublicBanner'];
export type PublicWhatsNew = components['schemas']['PublicWhatsNew'];
export type SemesterAlertConfig = components['schemas']['SemesterAlertConfig'];
export type MenuKey = keyof AppConfig['menu'];

// o admin liga e desliga funções e avisa semestres; o app relê quando config muda
export const appConfigQueryOptions = api.queryOptions(
    'get',
    '/public/config',
    {},
    { staleTime: 10_000, refetchInterval: 15_000, refetchOnWindowFocus: 'always' }
);

export function useAppConfig() {
    const query = useQuery(appConfigQueryOptions);
    const calendar = query.data?.calendar;
    useEffect(() => {
        setCustomSemesters(calendar ?? {});
    }, [calendar]);
    return {
        config: query.data,
        refreshing: query.isFetching,
        calendar,
        allowCurrentSchedule: Boolean(query.data?.flags?.current_plan),
        absenceUnit: query.data?.flags?.absence_hours ? ('hora' as const) : ('dia' as const),
        compactCards: query.data?.flags?.compact_cards !== false,
        graduationNotice: query.data?.flags?.graduation_notice !== false,
        // pedidos de material: o admin pode desligar a aba e o atendimento
        materialRequests: query.data?.flags?.material_requests !== false,
        alert: query.data?.alert,
        banner: query.data?.banner ?? null,
        whatsNew: query.data?.whats_new ?? null
    };
}

// antes da configuração chegar: tudo à mostra, menos a automatrícula que fica oculta por padrão
export const DEFAULT_HIDDEN = new Set(['automatricula']);

export function menuVisible(config: Pick<AppConfig, 'menu'> | undefined, key: string): boolean {
    if (!config) return !DEFAULT_HIDDEN.has(key);
    return config.menu[key] ?? !DEFAULT_HIDDEN.has(key);
}
