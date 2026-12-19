import type { WrappedPeriod } from './period';
import type { Grade, Wrapped } from './types';

const MIN_GRADED_CLASSES = 3;
const FAILING = new Set<Grade>(['MI', 'II', 'SR']);

export interface PublicCourseMetrics {
    /** Taxa de aprovação nas disciplinas do curso, do Anuário Estatístico (DPO), em %. */
    approvalRate: number | null;
    year: number | null;
}

/**
 * Comparativos só com dado público do curso: o ritmo do fluxo padrão (pela duração mínima da
 * matriz) e a taxa de aprovação das disciplinas no Anuário. Nada de outros alunos.
 */
export function buildComparisons({
    progress,
    minSemesters,
    grades,
    period,
    metrics
}: {
    progress: Wrapped['courseProgress'];
    minSemesters: number | null | undefined;
    grades: (Grade | null)[];
    period: WrappedPeriod;
    metrics: PublicCourseMetrics | null;
}): Wrapped['comparisons'] {
    const pace =
        progress && minSemesters && minSemesters > 0
            ? {
                  yours: Math.round((progress.end - progress.start) * 10) / 10,
                  standard: Math.round((1000 * period.semesters.length) / minSemesters) / 10
              }
            : null;
    const graded = grades.filter((grade): grade is Grade => grade !== null);
    const approval =
        graded.length >= MIN_GRADED_CLASSES && metrics?.approvalRate != null
            ? {
                  yours: Math.round(
                      (100 * graded.filter((grade) => !FAILING.has(grade)).length) / graded.length
                  ),
                  course: Math.round(metrics.approvalRate),
                  year: metrics.year
              }
            : null;
    return pace || approval ? { pace, approval } : null;
}

/** Comparativos desligados no painel somem do resultado, sem recalcular nada. */
export function filterComparisons(
    comparisons: Wrapped['comparisons'],
    allowed: { pace: boolean; approval: boolean }
): Wrapped['comparisons'] {
    if (!comparisons) return null;
    const pace = allowed.pace ? comparisons.pace : null;
    const approval = allowed.approval ? comparisons.approval : null;
    return pace || approval ? { pace, approval } : null;
}
