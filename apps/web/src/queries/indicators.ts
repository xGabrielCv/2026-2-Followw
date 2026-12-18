import type { components } from '#/queries/schema.gen';

import { api } from '#/queries/api';

export type CourseIndicatorsCatalog = components['schemas']['CourseIndicatorsCatalog'];
export type CourseIndicatorSummary = components['schemas']['CourseIndicatorSummary'];
export type CourseIndicatorsDetail = components['schemas']['CourseIndicatorsDetail'];
/** `preliminar` e `confiavel` são opcionais aqui: respostas antigas e testes não trazem. */
export type CourseYearMetrics = Omit<
    components['schemas']['CourseYearMetrics'],
    'preliminar' | 'confiavel'
> & { preliminar?: boolean; confiavel?: boolean };
export type PasCycleEntry = components['schemas']['PasCycleEntry'];
export type CutScoreEntry = components['schemas']['CutScoreEntry'];
export type EnemEditionInfo = components['schemas']['EnemEditionInfo'];
export type UnbDashboardSummary = components['schemas']['UnbDashboardSummary'];
export type PasParametersCatalog = components['schemas']['PasParametersCatalog'];

export interface PasPartStats {
    media: number;
    desvio_padrao: number;
}

export interface PasStageParameters {
    parte1_geral?: PasPartStats;
    ingles?: PasPartStats;
    espanhol?: PasPartStats;
    frances?: PasPartStats;
    parte2?: PasPartStats;
    redacao?: PasPartStats;
}

export interface PasProgramParameters {
    ciclo: string;
    fonte_parametros?: string;
    url?: string;
    linguagem_agrupada?: boolean;
    n_candidatos?: number;
    etapas: Record<string, PasStageParameters>;
}

const STALE_TIME = 30 * 60_000;

export const pasParametersQueryOptions = api.queryOptions(
    'get',
    '/public/courses/pas-parameters',
    {},
    { staleTime: STALE_TIME }
);

export const coursesIndicatorsSummaryQueryOptions = api.queryOptions(
    'get',
    '/public/courses/indicators',
    {},
    { staleTime: STALE_TIME }
);

export const coursesIndicatorsSummaryWithPreliminaryOptions = (preliminary?: boolean) =>
    api.queryOptions(
        'get',
        '/public/courses/indicators',
        preliminary !== undefined ? { params: { query: { preliminar: preliminary } } } : {},
        { staleTime: STALE_TIME }
    );

export const courseIndicatorsQueryOptions = (
    courseId: number,
    degree?: string | null,
    modality?: string | null,
    preliminary?: boolean
) =>
    api.queryOptions(
        'get',
        '/public/courses/{course_id}/indicators',
        {
            params: {
                path: { course_id: courseId },
                query: {
                    ...(degree ? { degree } : {}),
                    ...(modality ? { modality } : {}),
                    ...(preliminary !== undefined ? { preliminar: preliminary } : {})
                }
            }
        },
        { staleTime: STALE_TIME }
    );

export function formatPasScore(value: string | number | null | undefined): string {
    if (value == null) return 'Não informado';
    const numeric = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numeric)) return String(value);
    return new Intl.NumberFormat('pt-BR', {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3
    }).format(numeric);
}

export function formatIndicatorNumber(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('pt-BR').format(value);
}

export function formatIndicatorPercent(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value)}%`;
}
