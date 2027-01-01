import type {
    AcademicState,
    CurriculumModel,
    FlowEdge,
    FlowSubject,
    StateOf
} from '#/lib/curriculum/types';
import type { Classroom } from '#/queries/classrooms';
import type { CourseCurriculum } from '#/queries/curriculum';

import { curriculumEdges, unlockedSubjects } from '#/lib/curriculum/relations';
import { approvedCodes, covered, effectiveEquivalences, takenCodes } from '#/queries/subjects';

export const stateLabels: Record<AcademicState, string> = {
    completed: 'Concluída',
    enrolled: 'Em curso',
    overdue: 'Atrasada',
    pending: 'Pendente',
    unknown: 'Histórico indisponível'
};

const requirementCodes = (subjects: FlowSubject[]) =>
    new Set(
        subjects.flatMap(({ prerequisites, corequisites }) =>
            [...(prerequisites ?? []), ...(corequisites ?? [])].flatMap((group) =>
                group.map(({ code }) => code)
            )
        )
    );

/** O que vale por cada requisito de fora do fluxo: optativa da matriz ou matéria de outro curso. */
function outsideEquivalences(
    curriculum: CourseCurriculum,
    subjects: FlowSubject[],
    byCode: ReadonlyMap<string, FlowSubject>
): CurriculumModel['outside'] {
    const others = new Map(
        [...curriculum.periods.flatMap((block) => block.subjects), ...curriculum.complementary].map(
            (subject) => [subject.code, subject]
        )
    );
    const outside = new Map<string, string[][]>();
    for (const code of requirementCodes(subjects)) {
        if (byCode.has(code)) continue;
        const other = others.get(code);
        const groups = other
            ? effectiveEquivalences(other).map((group) => group.map((item) => item.code))
            : (curriculum.outside_equivalences?.[code] ?? []);
        const filled = groups.filter((group) => group.length > 0);
        if (filled.length > 0) outside.set(code, filled);
    }
    return outside;
}

/** Só os períodos regulares, sem repetir matérias e sem as que não têm nome no catálogo. */
export function normalizeCurriculum(curriculum: CourseCurriculum): CurriculumModel {
    const blocks = curriculum.periods
        .filter((block) => block.period > 0)
        .toSorted((a, b) => a.period - b.period);
    const byCode = new Map<string, FlowSubject>();
    for (const { period, subjects } of blocks) {
        for (const subject of subjects) {
            const name = subject.name;
            if (name?.trim() && !byCode.has(subject.code))
                byCode.set(subject.code, { ...subject, name, period });
        }
    }
    const subjects = [...byCode.values()];
    const edges = curriculumEdges(subjects, byCode);
    const outside = outsideEquivalences(curriculum, subjects, byCode);
    // alternativa no mesmo semestre ou depois faria a linha voltar; segue só no modal
    const backwards = ({ kind, alternative, source, target }: FlowEdge) =>
        kind === 'prerequisite' &&
        alternative &&
        byCode.get(source)!.period >= byCode.get(target)!.period;
    return {
        periods: [...new Set(blocks.map((block) => block.period))],
        subjects,
        byCode,
        edges: edges.filter((edge) => !backwards(edge)),
        unlocks: unlockedSubjects(edges, byCode, outside),
        outside
    };
}

/** `manual` são as matérias que o aluno marcou como concluídas, valendo como aprovadas. */
export function academicState(
    history: Classroom[] | undefined,
    currentPeriod: number | null,
    manual: ReadonlySet<string> = new Set()
): StateOf {
    if (!history) return () => 'unknown';
    const approved = new Set([...approvedCodes(history), ...manual]);
    const taken = takenCodes(history, approved);
    const state = (subject: FlowSubject): AcademicState => {
        if (covered(approved, subject)) return 'completed';
        if (covered(taken, subject)) return 'enrolled';
        if (currentPeriod !== null && subject.period <= currentPeriod) return 'overdue';
        return 'pending';
    };
    return Object.assign(state, { approved, taken });
}

export function initialMobilePeriod(periods: number[], ownCourse: boolean, current: number | null) {
    if (!periods.length) return null;
    if (!ownCourse || current === null) return periods[0];
    return periods.reduce((closest, period) =>
        Math.abs(period - current) < Math.abs(closest - current) ? period : closest
    );
}
