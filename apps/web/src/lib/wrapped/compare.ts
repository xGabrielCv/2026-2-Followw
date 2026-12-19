import type { WrappedPeriod } from './period';
import type { Grade, Wrapped } from './types';

const MIN_GRADED_CLASSES = 3;
const FAILING = new Set<Grade>(['MI', 'II', 'SR']);

/** Situações do gráfico do SIGAA que contam como aprovação e como reprovação; trancado e matriculado ficam de fora. */
const APPROVED_SITUATIONS = new Set(['aprovado', 'aprovado_por_nota']);
const FAILED_SITUATIONS = new Set([
    'reprovado',
    'reprovado_por_faltas',
    'reprovado_por_media_e_por_faltas',
    'reprovado_por_nota',
    'reprovado_por_nota_e_faltas'
]);

/**
 * Aprovação de todos os alunos da turma, entre os que terminaram (sem trancados nem quem ainda
 * cursa), pelo gráfico público de situação. `null` quando o gráfico não traz aprovados nem reprovados.
 */
export function cohortApprovalRate(
    shares: readonly { situation: string; percentage: number }[] | null | undefined
) {
    if (!shares?.length) return null;
    let approved = 0;
    let failed = 0;
    for (const share of shares) {
        if (APPROVED_SITUATIONS.has(share.situation)) approved += share.percentage;
        else if (FAILED_SITUATIONS.has(share.situation)) failed += share.percentage;
    }
    return approved + failed > 0 ? (100 * approved) / (approved + failed) : null;
}

export interface CohortInput {
    grade: Grade | null;
    /** Aprovação de todos os alunos da turma, em %, ou `null` sem estatística. */
    rate: number | null;
    students: number;
}

/**
 * Compara a pessoa com todos os alunos das mesmas turmas: só entram turmas com menção dela e
 * estatística pública. Com a lista de alunos de todas, pesa pelo tamanho da turma; senão, média simples.
 */
export function buildClassroomApproval(
    items: readonly CohortInput[]
): NonNullable<Wrapped['comparisons']>['classrooms'] {
    const usable = items.filter((item) => item.grade !== null && item.rate !== null);
    if (usable.length < MIN_GRADED_CLASSES) return null;
    const weighted = usable.every((item) => item.students > 0);
    const weight = (item: CohortInput) => (weighted ? item.students : 1);
    const total = usable.reduce((sum, item) => sum + weight(item), 0);
    const everyone = usable.reduce((sum, item) => sum + weight(item) * (item.rate ?? 0), 0) / total;
    const passed = usable.filter((item) => item.grade && !FAILING.has(item.grade)).length;
    return {
        yours: Math.round((100 * passed) / usable.length),
        everyone: Math.round(everyone),
        count: usable.length,
        of: items.length
    };
}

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
    metrics,
    cohorts = []
}: {
    progress: Wrapped['courseProgress'];
    minSemesters: number | null | undefined;
    grades: (Grade | null)[];
    period: WrappedPeriod;
    metrics: PublicCourseMetrics | null;
    cohorts?: readonly CohortInput[];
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
    const classrooms = buildClassroomApproval(cohorts);
    return pace || approval || classrooms ? { pace, approval, classrooms } : null;
}

/** Comparativos desligados no painel somem do resultado, sem recalcular nada. */
export function filterComparisons(
    comparisons: Wrapped['comparisons'],
    allowed: { pace: boolean; approval: boolean; classrooms?: boolean }
): Wrapped['comparisons'] {
    if (!comparisons) return null;
    const pace = allowed.pace ? comparisons.pace : null;
    const approval = allowed.approval ? comparisons.approval : null;
    const classrooms = allowed.classrooms === false ? null : (comparisons.classrooms ?? null);
    return pace || approval || classrooms ? { pace, approval, classrooms } : null;
}
