import { useSyncExternalStore } from 'react';

import type { Comparison, SubjectRate } from '#/queries/comparison';
import type { OutcomeRates } from '#/queries/outcomes';
import type { components } from '#/queries/schema.gen';

import { STORAGE_KEYS, localStorageRepository } from '#/lib/local-storage';

export type ExternalOutcomeRates = components['schemas']['ExternalOutcomeRates'];
export type ExternalSubjectRate = components['schemas']['ExternalSubjectRate'];

export const STATISTICS_SOURCES = ['average', 'hybrid', 'followw', 'tamburetei'] as const;
export type StatisticsSource = (typeof STATISTICS_SOURCES)[number];
export type ResolvedOrigin = 'followw' | 'tamburetei' | 'combined';

export const DEFAULT_STATISTICS_SOURCE: StatisticsSource = 'average';

export const STATISTICS_SOURCE_LABELS: Record<StatisticsSource, string> = {
    average: 'Média combinada',
    hybrid: 'Followw + auxiliar',
    followw: 'Só Followw',
    tamburetei: 'Só Tamburetei'
};

export const STATISTICS_SOURCE_DESCRIPTIONS: Record<StatisticsSource, string> = {
    average: 'Dá o mesmo peso às taxas de cada fonte e usa a disponível quando só uma tem dados.',
    hybrid: 'Prioriza as turmas compartilhadas no Followw e completa lacunas com o histórico público do Tamburetei/DPO.',
    followw: 'Exibe apenas as médias das turmas liberadas por estudantes do Followw.',
    tamburetei: 'Exibe apenas os índices históricos públicos do Tamburetei UnB / DPO.'
};

export const ORIGIN_LABELS: Record<ResolvedOrigin, string> = {
    followw: 'Followw',
    tamburetei: 'Tamburetei / DPO',
    combined: 'Média Followw + Tamburetei'
};

export function isStatisticsSource(value: unknown): value is StatisticsSource {
    return STATISTICS_SOURCES.some((item) => item === value);
}

export function readStatisticsSource(): StatisticsSource {
    const stored = localStorageRepository.get(STORAGE_KEYS.STATS_SOURCE);
    return isStatisticsSource(stored) ? stored : DEFAULT_STATISTICS_SOURCE;
}

const listeners = new Set<() => void>();

export function subscribeStatisticsSource(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function saveStatisticsSource(mode: StatisticsSource): void {
    if (mode === DEFAULT_STATISTICS_SOURCE)
        localStorageRepository.remove(STORAGE_KEYS.STATS_SOURCE);
    else localStorageRepository.set(STORAGE_KEYS.STATS_SOURCE, mode);
    for (const listener of listeners) listener();
}

export function useStatisticsSource(): StatisticsSource {
    return useSyncExternalStore(
        subscribeStatisticsSource,
        readStatisticsSource,
        () => DEFAULT_STATISTICS_SOURCE
    );
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function toOutcomeRates(external: ExternalOutcomeRates): OutcomeRates {
    return {
        classrooms: external.classrooms,
        approved: external.approved,
        failed: external.failed,
        dropped: external.dropped
    };
}

function averageSources(followw: OutcomeRates, external: ExternalOutcomeRates): OutcomeRates {
    return {
        classrooms: followw.classrooms,
        approved: round1((followw.approved + external.approved) / 2),
        failed: round1((followw.failed + external.failed) / 2),
        dropped: round1((followw.dropped + external.dropped) / 2)
    };
}

export interface ResolvedRates {
    rates: OutcomeRates | null;
    origin: ResolvedOrigin | null;
    label: string | null;
}

/** Resolve o índice exibido de acordo com a preferência de origem escolhida em Perfil › Estatísticas acadêmicas. */
export function resolveOutcomeRates(
    followw: OutcomeRates | null | undefined,
    external: ExternalOutcomeRates | null | undefined,
    mode: StatisticsSource
): ResolvedRates {
    const fw = followw ?? null;
    const ext = external ?? null;

    if (mode === 'followw') {
        return fw
            ? { rates: fw, origin: 'followw', label: ORIGIN_LABELS.followw }
            : { rates: null, origin: null, label: null };
    }
    if (mode === 'tamburetei') {
        return ext
            ? {
                  rates: toOutcomeRates(ext),
                  origin: 'tamburetei',
                  label: ORIGIN_LABELS.tamburetei
              }
            : { rates: null, origin: null, label: null };
    }
    if (mode === 'average') {
        if (fw && ext) {
            return {
                rates: averageSources(fw, ext),
                origin: 'combined',
                label: ORIGIN_LABELS.combined
            };
        }
        if (fw) return { rates: fw, origin: 'followw', label: ORIGIN_LABELS.followw };
        if (ext) {
            return {
                rates: toOutcomeRates(ext),
                origin: 'tamburetei',
                label: ORIGIN_LABELS.tamburetei
            };
        }
        return { rates: null, origin: null, label: null };
    }
    if (fw) return { rates: fw, origin: 'followw', label: ORIGIN_LABELS.followw };
    if (ext) {
        return {
            rates: toOutcomeRates(ext),
            origin: 'tamburetei',
            label: ORIGIN_LABELS.tamburetei
        };
    }
    return { rates: null, origin: null, label: null };
}

export interface ResolvedComparison {
    comparison: Comparison;
    originByCode: Map<string, ResolvedOrigin>;
}

/** Aplica a preferência de fonte sobre `/public/subjects/comparison` inteiramente no aparelho. */
export function resolveComparisonData(
    data: Comparison,
    mode: StatisticsSource
): ResolvedComparison {
    const followwByCode = new Map(data.subjects.map((item) => [item.code, item]));
    const externalByCode = new Map((data.external_subjects ?? []).map((item) => [item.code, item]));
    const codes = new Set([...followwByCode.keys(), ...externalByCode.keys()]);
    const originByCode = new Map<string, ResolvedOrigin>();
    const merged: SubjectRate[] = [];

    for (const code of codes) {
        const fw = followwByCode.get(code);
        const ext = externalByCode.get(code);
        const resolved = resolveOutcomeRates(fw?.rates, ext?.rates, mode);
        if (!resolved.rates || !resolved.origin) continue;
        originByCode.set(code, resolved.origin);
        merged.push({
            code,
            name: fw?.name ?? ext?.name ?? code,
            rates: resolved.rates
        });
    }
    merged.sort((a, b) => b.rates.failed - a.rates.failed || a.code.localeCompare(b.code));

    const nextUnb = resolveOutcomeRates(data.unb, data.external_unb, mode).rates;
    const nextCourse = resolveOutcomeRates(data.course, data.external_course, mode).rates;

    return {
        comparison: {
            ...data,
            unb: nextUnb,
            course: nextCourse,
            subjects: merged
        },
        originByCode
    };
}
