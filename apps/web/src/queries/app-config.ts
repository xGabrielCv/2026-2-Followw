import { useQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import { useEffect } from 'react';

import type { components } from '#/queries/schema.gen';

import { setCustomSemesters } from '#/calendar';
import { api } from '#/queries/api';
import { stillComing } from '#/queries/load';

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
    // a configuração pode chegar antes de a página hidratar; o SSR não a tem
    const data = useHydrated() ? query.data : undefined;
    const calendar = query.data?.calendar;
    useEffect(() => {
        setCustomSemesters(calendar ?? {});
    }, [calendar]);
    return {
        config: data,
        calendar: data?.calendar,
        allowCurrentSchedule: Boolean(data?.flags?.current_plan),
        absenceUnit: data?.flags?.absence_hours ? ('hora' as const) : ('dia' as const),
        compactCards: data?.flags?.compact_cards !== false,
        graduationNotice: data?.flags?.graduation_notice !== false,
        dpoPreliminaryEnabled: data?.flags?.dpo_preliminar !== false,
        dpoPreliminaryDefault:
            data?.entry?.dpo_preliminar_padrao === 'fechados'
                ? ('fechados' as const)
                : ('incluir' as const),
        campusRadar: data?.flags?.campus_radar !== false,
        retentionRanking: data?.flags?.retention_ranking !== false,
        specificEqAlerts: data?.flags?.specific_eq_alerts !== false,
        freeCreditSim: data?.flags?.free_credit_sim !== false,
        pasSimulator: data?.flags?.pas_simulator !== false,
        courseCompare: data?.flags?.course_compare !== false,
        muralFavorites: data?.flags?.mural_favorites !== false,
        demandRanking: data?.flags?.demand_ranking !== false,
        semesterQuickActions: data?.flags?.semester_quick_actions !== false,
        unbContacts: data?.flags?.unb_contacts !== false,
        semesterLock: data?.flags?.semester_lock !== false,
        wrapped: data?.flags?.wrapped !== false,
        // o cartão da Início se liga à parte: dá para deixar só os períodos anteriores, na Conta
        wrappedCard: data?.flags?.wrapped_home_card !== false,
        wrappedPreload: data?.flags?.wrapped_preload === true,
        // cartas extras: nascem desligadas, o admin liga uma a uma
        wrappedExtras: {
            busyDay: data?.flags?.wrapped_card_busy_day === true,
            busyMonth: data?.flags?.wrapped_card_busy_month === true,
            streak: data?.flags?.wrapped_card_streak === true,
            timeline: data?.flags?.wrapped_card_timeline === true,
            campusDays: data?.flags?.wrapped_card_campus_days === true,
            hours: data?.flags?.wrapped_card_hours === true
        },
        wrappedClassmates: data?.flags?.wrapped_classmates !== false,
        wrappedComparePace: data?.flags?.wrapped_compare_pace !== false,
        wrappedCompareApproval: data?.flags?.wrapped_compare_approval !== false,
        wrappedCompareClassrooms: data?.flags?.wrapped_compare_classrooms !== false,
        wrappedAudit: data?.flags?.wrapped_audit !== false,
        wrappedPeriod: data?.entry?.wrapped_period ?? 'auto',
        wrappedOpens: data?.entry?.wrapped_opens ?? '98%',
        wrappedCloses: data?.entry?.wrapped_closes ?? '10%',
        // recap mensal: nunca junto com o Wrapped (o servidor garante)
        recap: data?.flags?.recap === true,
        recapConfig: data?.recap,
        // contagem até o verão na Início: nasce desligada
        classroomScores: data?.flags?.classroom_scores !== false,
        calendarFile: data?.flags?.calendar_file !== false,
        backgroundSync: data?.flags?.background_sync !== false,
        dataExport: data?.flags?.data_export !== false,
        passwordExplainer: data?.flags?.password_explainer !== false,
        summerCountdown: data?.entry?.home_summer_countdown ?? ('desligado' as const),
        entry: data?.entry,
        doneNotice: data?.flags?.done_notice !== false,
        // pedidos de material: o admin pode desligar a aba e o atendimento
        materialRequests: data?.flags?.material_requests !== false,
        alert: data?.alert,
        banner: data?.banner ?? null,
        whatsNew: data?.whats_new ?? null
    };
}

/**
 * A primeira resposta da configuração ainda pode chegar: quem muda de tamanho com ela guarda o
 * lugar. Falhou uma vez, não espera mais: cada tela que abre pede de novo, e a espera recomeçaria.
 */
export function useAppConfigComing(): boolean {
    const query = useQuery(appConfigQueryOptions);
    return !useHydrated() || (stillComing(query) && !query.isFetched && query.failureCount === 0);
}

/** O que o painel pode pausar para novas publicações; o que já foi publicado continua à mostra. */
export type PausableFeature =
    | 'forum'
    | 'groups'
    | 'lost_items'
    | 'materials'
    | 'reports'
    | 'reviews'
    | 'tutorials';

export function useFeaturePaused(feature: PausableFeature): boolean {
    const { data } = useQuery(appConfigQueryOptions);
    return useHydrated() && data?.flags?.[feature] === false;
}

// antes da configuração chegar: tudo à mostra, menos a automatrícula que fica oculta por padrão
export const DEFAULT_HIDDEN = new Set(['automatricula']);

export function menuVisible(config: Pick<AppConfig, 'menu'> | undefined, key: string): boolean {
    if (!config) return !DEFAULT_HIDDEN.has(key);
    return config.menu[key] ?? !DEFAULT_HIDDEN.has(key);
}
