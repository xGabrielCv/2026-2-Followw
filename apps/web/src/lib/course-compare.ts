import type { CourseCurriculum } from '#/queries/curriculum';
import type {
    CourseIndicatorsDetail,
    CourseYearMetrics,
    CutScoreEntry,
    PasCycleEntry
} from '#/queries/indicators';

export type ComparisonDirection = 'higher_is_better' | 'lower_is_better' | 'neutral_only';
export type DiffTone = 'favorable' | 'unfavorable' | 'neutral' | 'incompatible';

export interface DiffOutcome {
    toneA: DiffTone;
    toneB: DiffTone;
    deltaText: string | null;
    reason?: string;
}

export function evaluateMetricDiff(
    valA: number | null | undefined,
    valB: number | null | undefined,
    direction: ComparisonDirection,
    options?: {
        compatible?: boolean;
        incompatibleReason?: string;
        epsilon?: number;
        unitSuffix?: string;
        decimals?: number;
    }
): DiffOutcome {
    const compatible = options?.compatible ?? true;
    if (!compatible) {
        return {
            toneA: 'incompatible',
            toneB: 'incompatible',
            deltaText: 'Bases distintas',
            reason:
                options?.incompatibleReason ??
                'Períodos, escalas ou situação preliminar diferentes.'
        };
    }

    if (valA == null || !Number.isFinite(valA) || valB == null || !Number.isFinite(valB)) {
        return {
            toneA: 'neutral',
            toneB: 'neutral',
            deltaText: null
        };
    }

    const eps = options?.epsilon ?? 0.001;
    const diff = valA - valB;
    const absDiff = Math.abs(diff);
    const decimals = options?.decimals ?? 1;
    const suffix = options?.unitSuffix ? ` ${options.unitSuffix}` : '';
    const formattedDiff = new Intl.NumberFormat('pt-BR', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    }).format(absDiff);

    if (absDiff <= eps) {
        return {
            toneA: 'neutral',
            toneB: 'neutral',
            deltaText: 'Equivalente'
        };
    }

    if (direction === 'neutral_only') {
        return {
            toneA: 'neutral',
            toneB: 'neutral',
            deltaText: `Diferença de ${formattedDiff}${suffix}`
        };
    }

    const aWins = direction === 'higher_is_better' ? diff > 0 : diff < 0;
    return {
        toneA: aWins ? 'favorable' : 'unfavorable',
        toneB: aWins ? 'unfavorable' : 'favorable',
        deltaText: `${diff > 0 ? '+' : '−'}${formattedDiff}${suffix}`
    };
}

export function findCommonDpoYear(
    histA: CourseYearMetrics[] | undefined,
    histB: CourseYearMetrics[] | undefined
): {
    year: number | null;
    metricsA: CourseYearMetrics | null;
    metricsB: CourseYearMetrics | null;
    compatible: boolean;
    reason?: string;
} {
    const aList = histA ?? [];
    const bList = histB ?? [];
    if (aList.length === 0 && bList.length === 0) {
        return { year: null, metricsA: null, metricsB: null, compatible: true };
    }
    const bByYear = new Map(bList.map((item) => [item.ano, item]));
    for (const aItem of aList) {
        const bItem = bByYear.get(aItem.ano);
        if (bItem) {
            const samePrelim = Boolean(aItem.preliminar) === Boolean(bItem.preliminar);
            return {
                year: aItem.ano,
                metricsA: aItem,
                metricsB: bItem,
                compatible: samePrelim,
                reason: samePrelim
                    ? undefined
                    : `Um registro em ${aItem.ano} é preliminar e o outro é consolidado.`
            };
        }
    }
    const latestA = aList[0] ?? null;
    const latestB = bList[0] ?? null;
    return {
        year: null,
        metricsA: latestA,
        metricsB: latestB,
        compatible: !(latestA && latestB),
        reason:
            latestA && latestB
                ? `Sem ano DPO em comum (${latestA.ano} vs ${latestB.ano}).`
                : undefined
    };
}

export function findCommonPasCycle(
    histA: PasCycleEntry[] | undefined,
    histB: PasCycleEntry[] | undefined,
    quotaKey: string
): {
    cycle: string | null;
    entryA: PasCycleEntry | null;
    entryB: PasCycleEntry | null;
    scoreA: number | null;
    scoreB: number | null;
    compatible: boolean;
    reason?: string;
} {
    const parseVal = (entry: PasCycleEntry | null): number | null => {
        if (!entry) return null;
        const raw = quotaKey === 'universal' ? entry.minimo : entry.cotas?.[quotaKey]?.minimo;
        if (!raw?.trim()) return null;
        const num = Number(raw.replace(',', '.'));
        return Number.isFinite(num) ? num : null;
    };

    const aList = histA ?? [];
    const bList = histB ?? [];
    const bByCycle = new Map(bList.map((e) => [e.ciclo, e]));
    for (const aEntry of aList) {
        const bEntry = bByCycle.get(aEntry.ciclo);
        if (bEntry) {
            return {
                cycle: aEntry.ciclo,
                entryA: aEntry,
                entryB: bEntry,
                scoreA: parseVal(aEntry),
                scoreB: parseVal(bEntry),
                compatible: true
            };
        }
    }
    const firstA = aList[0] ?? null;
    const firstB = bList[0] ?? null;
    return {
        cycle: firstA?.ciclo ?? firstB?.ciclo ?? null,
        entryA: firstA,
        entryB: firstB,
        scoreA: parseVal(firstA),
        scoreB: parseVal(firstB),
        compatible: !(firstA && firstB),
        reason:
            firstA && firstB
                ? `Ciclos do PAS diferentes (${firstA.ciclo} vs ${firstB.ciclo}).`
                : undefined
    };
}

export function findCommonVestibularEdition(
    histA: CutScoreEntry[] | undefined,
    histB: CutScoreEntry[] | undefined,
    quotaKey: string
): {
    edition: string | null;
    scoreA: number | null;
    scoreB: number | null;
    compatible: boolean;
    reason?: string;
} {
    const parseVal = (entry: CutScoreEntry | null): number | null => {
        if (!entry) return null;
        const raw = quotaKey === 'universal' ? entry.minimo : entry.cotas?.[quotaKey]?.minimo;
        if (!raw?.trim()) return null;
        const num = Number(raw.replace(',', '.'));
        return Number.isFinite(num) ? num : null;
    };

    const aList = histA ?? [];
    const bList = histB ?? [];
    const bByEd = new Map(bList.map((e) => [e.edicao, e]));
    for (const aEntry of aList) {
        const bEntry = bByEd.get(aEntry.edicao);
        if (bEntry) {
            return {
                edition: aEntry.edicao,
                scoreA: parseVal(aEntry),
                scoreB: parseVal(bEntry),
                compatible: true
            };
        }
    }
    const firstA = aList[0] ?? null;
    const firstB = bList[0] ?? null;
    return {
        edition: firstA?.edicao ?? firstB?.edicao ?? null,
        scoreA: parseVal(firstA),
        scoreB: parseVal(firstB),
        compatible: !(firstA && firstB),
        reason:
            firstA && firstB
                ? `Edições de Vestibular diferentes (${firstA.edicao} vs ${firstB.edicao}).`
                : undefined
    };
}

export interface CurriculumSummary {
    matrixCode: string;
    validFrom: string;
    totalWorkload: number | null;
    requiredWorkload: number | null;
    optionalMinWorkload: number | null;
    complementaryMinWorkload: number | null;
    electiveMaxWorkload: number | null;
    minSemesters: number | null;
    maxSemesters: number | null;
    creditsApprox: number | null;
    requiredCount: number;
    hasTccRequired: boolean;
    hasEstagioRequired: boolean;
}

export function summarizeCurriculum(cur: CourseCurriculum | undefined): CurriculumSummary | null {
    if (!cur) return null;
    let requiredCount = 0;
    let hasTccRequired = false;
    let hasEstagioRequired = false;
    for (const period of cur.periods ?? []) {
        if (period.period === 0) continue;
        for (const subj of period.subjects ?? []) {
            requiredCount += 1;
            const normName = (subj.name ?? '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase();
            if (
                normName.includes('trabalho de conclusao') ||
                normName.includes('monografia') ||
                /\btcc\b/.test(normName)
            ) {
                hasTccRequired = true;
            }
            if (normName.includes('estagio')) {
                hasEstagioRequired = true;
            }
        }
    }
    return {
        matrixCode: cur.code,
        validFrom: cur.valid_from,
        totalWorkload: cur.total_workload ?? null,
        requiredWorkload: cur.required_workload ?? null,
        optionalMinWorkload: cur.optional_min_workload ?? null,
        complementaryMinWorkload: cur.complementary_min_workload ?? null,
        electiveMaxWorkload: cur.elective_max_workload ?? null,
        minSemesters: cur.min_semesters ?? null,
        maxSemesters: cur.max_semesters ?? null,
        creditsApprox: cur.total_workload ? Math.round(cur.total_workload / 15) : null,
        requiredCount,
        hasTccRequired,
        hasEstagioRequired
    };
}

function extractMetricValue(
    m: CourseYearMetrics | undefined,
    field: 'evasao' | 'aprovacao' | 'matriculados'
): number | null {
    if (!m) return null;
    if (field === 'evasao') return m.taxa_evasao ?? null;
    if (field === 'aprovacao') return m.disciplinas?.taxa_aprovacao ?? null;
    return m.matriculados ?? null;
}

export function buildComparisonSeries(
    detailA: CourseIndicatorsDetail | undefined,
    detailB: CourseIndicatorsDetail | undefined,
    field: 'evasao' | 'aprovacao' | 'matriculados' | 'pas'
): Array<Record<string, string | number | null>> {
    if (field === 'pas') {
        const cycles = new Set<string>();
        for (const e of detailA?.pas_history ?? []) cycles.add(e.ciclo);
        for (const e of detailB?.pas_history ?? []) cycles.add(e.ciclo);
        const sorted = [...cycles].toSorted();
        const mapA = new Map((detailA?.pas_history ?? []).map((e) => [e.ciclo, e]));
        const mapB = new Map((detailB?.pas_history ?? []).map((e) => [e.ciclo, e]));
        return sorted.map((ciclo) => {
            const aRaw = mapA.get(ciclo)?.minimo;
            const bRaw = mapB.get(ciclo)?.minimo;
            return {
                periodo: ciclo,
                valorA: aRaw != null ? Number(aRaw.replace(',', '.')) : null,
                valorB: bRaw != null ? Number(bRaw.replace(',', '.')) : null
            };
        });
    }

    const years = new Set<number>();
    for (const m of detailA?.historical_metrics ?? []) years.add(m.ano);
    for (const m of detailB?.historical_metrics ?? []) years.add(m.ano);
    const sortedYears = [...years].toSorted((x, y) => x - y);
    const mapA = new Map((detailA?.historical_metrics ?? []).map((m) => [m.ano, m]));
    const mapB = new Map((detailB?.historical_metrics ?? []).map((m) => [m.ano, m]));

    return sortedYears.map((ano) => ({
        periodo: String(ano),
        valorA: extractMetricValue(mapA.get(ano), field),
        valorB: extractMetricValue(mapB.get(ano), field)
    }));
}
