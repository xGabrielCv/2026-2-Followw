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
        dpoPreliminaryEnabled: query.data?.flags?.dpo_preliminar !== false,
        dpoPreliminaryDefault:
            query.data?.entry?.dpo_preliminar_padrao === 'fechados'
                ? ('fechados' as const)
                : ('incluir' as const),
        campusRadar: query.data?.flags?.campus_radar !== false,
        retentionRanking: query.data?.flags?.retention_ranking !== false,
        specificEqAlerts: query.data?.flags?.specific_eq_alerts !== false,
        freeCreditSim: query.data?.flags?.free_credit_sim !== false,
        pasSimulator: query.data?.flags?.pas_simulator !== false,
        courseCompare: query.data?.flags?.course_compare !== false,
        muralFavorites: query.data?.flags?.mural_favorites !== false,
        demandRanking: query.data?.flags?.demand_ranking !== false,
        semesterQuickActions: query.data?.flags?.semester_quick_actions !== false,
        unbContacts: query.data?.flags?.unb_contacts !== false,
        semesterLock: query.data?.flags?.semester_lock !== false,
        wrapped: query.data?.flags?.wrapped !== false,
        // o cartão da Início e o item de Conta se ligam à parte: dá para deixar só Conta (períodos anteriores)
        wrappedCard: query.data?.flags?.wrapped_home_card !== false,
        wrappedPreload: query.data?.flags?.wrapped_preload === true,
        wrappedAccount: query.data?.flags?.wrapped_account !== false,
        // cartas extras: nascem desligadas, o admin liga uma a uma
        wrappedExtras: {
            busyDay: query.data?.flags?.wrapped_card_busy_day === true,
            busyMonth: query.data?.flags?.wrapped_card_busy_month === true,
            streak: query.data?.flags?.wrapped_card_streak === true,
            timeline: query.data?.flags?.wrapped_card_timeline === true,
            campusDays: query.data?.flags?.wrapped_card_campus_days === true,
            hours: query.data?.flags?.wrapped_card_hours === true
        },
        wrappedClassmates: query.data?.flags?.wrapped_classmates !== false,
        wrappedComparePace: query.data?.flags?.wrapped_compare_pace !== false,
        wrappedCompareApproval: query.data?.flags?.wrapped_compare_approval !== false,
        wrappedCompareClassrooms: query.data?.flags?.wrapped_compare_classrooms !== false,
        wrappedAudit: query.data?.flags?.wrapped_audit !== false,
        wrappedPeriod: query.data?.entry?.wrapped_period ?? 'auto',
        wrappedOpens: query.data?.entry?.wrapped_opens ?? '98%',
        wrappedCloses: query.data?.entry?.wrapped_closes ?? '10%',
        // recap mensal: nunca junto com o Wrapped (o servidor garante)
        recap: query.data?.flags?.recap === true,
        recapConfig: query.data?.recap,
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
