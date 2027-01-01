import type { AcademicState, CurriculumModel, FlowSubject, StateOf } from '#/lib/curriculum/types';
import type { Classroom } from '#/queries/classrooms';
import type { components } from '#/queries/schema.gen';

import { doneSoFar, requirementMet, withinReach } from '#/lib/curriculum/relations';
import { nextRegularSemester } from '#/lib/offer';
import { finalGrade } from '#/queries/classrooms';

type Grade = components['schemas']['Grade'];

export const GRADES: Grade[] = ['SS', 'MS', 'MM', 'MI', 'II', 'SR'];
const APPROVED: ReadonlySet<Grade> = new Set(['SS', 'MS', 'MM']);

export interface Tally {
    subjects: number;
    hours: number;
}

export interface FlowStatistics {
    total: Tally;
    completed: Tally;
    enrolled: Tally;
    overdue: FlowSubject[];
    /** Pendentes cujos pré-requisitos já foram cumpridos. */
    available: FlowSubject[];
    periods: { period: number; total: number; completed: number; enrolled: number }[];
    /** Menor número de semestres para o resto, pela cadeia de pré-requisitos. */
    remainingSemesters: number;
}

const tally = (subjects: FlowSubject[]): Tally => ({
    subjects: subjects.length,
    hours: subjects.reduce((total, subject) => total + (subject.hours ?? 0), 0)
});

/** Algum grupo de pré-requisitos inteiro já aprovado, ou nenhum exigido. */
const prerequisitesMet = (model: CurriculumModel, state: StateOf, subject: FlowSubject) => {
    const { done, taken } = doneSoFar(model, state);
    return (
        !subject.prerequisites?.length ||
        subject.prerequisites.some(
            (group) =>
                group.length > 0 &&
                group.every(({ code }) => requirementMet(model.outside, code, done, taken))
        )
    );
};

/**
 * Os grupos alternativos que dá para cumprir. Um código antigo, fora da matriz e do histórico, não
 * serve de caminho quando há outro; se só houver desses, eles ficam, para não esconder a exigência.
 */
export function possibleGroups(
    model: CurriculumModel,
    state: StateOf,
    groups: FlowSubject['prerequisites']
) {
    const filled = (groups ?? []).filter((group) => group.length > 0);
    const reachable = (code: string) =>
        Boolean(model.byCode.has(code) || state.approved?.has(code) || state.taken?.has(code));
    const own = withinReach(model, state);
    const possible = filled.filter((group) =>
        group.every(({ code }) => requirementMet(model.outside, code, reachable, own))
    );
    return possible.length > 0 ? possible : filled;
}

/** Números do fluxo obrigatório a partir do estado de cada matéria. */
export function flowStatistics(model: CurriculumModel, state: StateOf): FlowStatistics {
    const states = new Map(model.subjects.map((subject) => [subject.code, state(subject)]));
    const withState = (wanted: AcademicState) =>
        model.subjects.filter((subject) => states.get(subject.code) === wanted);
    const done = new Set(withState('completed').map((subject) => subject.code));
    const open = model.subjects.filter(
        (subject) => !done.has(subject.code) && states.get(subject.code) !== 'enrolled'
    );

    // profundidade de cada matéria restante na cadeia de pré-requisitos também restantes. Sobe pela
    // cadeia, e não pela ordem dos períodos: há curso em que o pré-requisito vem num período depois
    const remaining = new Map(open.map((subject) => [subject.code, subject]));
    const depth = new Map<string, number>();
    const visiting = new Set<string>();
    const own = withinReach(model, state);
    const deepest = (codes: readonly string[]) => Math.max(0, ...codes.map(depthOf));
    // requisito de fora do fluxo custa o que custar a opção mais curta que vale por ele
    const cost = (code: string) => {
        if (model.byCode.has(code) || state.approved?.has(code)) return depthOf(code);
        const groups = (model.outside.get(code) ?? []).filter((group) => group.every(own));
        return groups.length > 0 ? Math.min(...groups.map(deepest)) : 0;
    };
    function depthOf(code: string): number {
        const subject = remaining.get(code);
        if (!subject || visiting.has(code)) return 0; // já cumprida, ou ciclo no dado
        const known = depth.get(code);
        if (known !== undefined) return known;
        visiting.add(code);
        // com grupos alternativos de pré-requisitos, basta o grupo mais curto
        const before = possibleGroups(model, state, subject.prerequisites).map((group) =>
            Math.max(0, ...group.map((requirement) => cost(requirement.code)))
        );
        visiting.delete(code);
        const value = 1 + (before.length > 0 ? Math.min(...before) : 0);
        depth.set(code, value);
        return value;
    }

    return {
        total: tally(model.subjects),
        completed: tally(withState('completed')),
        enrolled: tally(withState('enrolled')),
        overdue: withState('overdue'),
        available: open.filter((subject) => prerequisitesMet(model, state, subject)),
        periods: model.periods.map((period) => {
            const items = model.subjects.filter((subject) => subject.period === period);
            const count = (wanted: AcademicState) =>
                items.filter((subject) => states.get(subject.code) === wanted).length;
            return {
                period,
                total: items.length,
                completed: count('completed'),
                enrolled: count('enrolled')
            };
        }),
        remainingSemesters: Math.max(0, ...open.map((subject) => depthOf(subject.code)))
    };
}

/** Semestre em que o último dos `count` semestres restantes termina, a partir de `current`. */
export function projectedSemester(current: string, count: number) {
    let semester = current;
    for (let index = 0; index < count; index++) semester = nextRegularSemester(semester);
    return semester;
}

export interface HistoryStatistics {
    grades: Record<Grade, number>;
    graded: number;
    approvalRate: number | null;
    dropped: number;
    /** Horas aprovadas por semestre, do mais antigo ao mais recente. */
    hoursBySemester: { semester: string; hours: number }[];
}

/** Menções, aprovação e carga aprovada por semestre nas turmas encerradas. */
export function historyStatistics(history: Classroom[]): HistoryStatistics {
    const grades: Record<Grade, number> = { SS: 0, MS: 0, MM: 0, MI: 0, II: 0, SR: 0 };
    const hours = new Map<string, number>();
    let approved = 0;
    for (const classroom of history) {
        const grade = finalGrade(classroom);
        if (!grade) continue;
        grades[grade] += 1;
        if (!APPROVED.has(grade)) continue;
        approved += 1;
        hours.set(
            classroom.semester,
            (hours.get(classroom.semester) ?? 0) + (classroom.subject.hours ?? 0)
        );
    }
    const graded = GRADES.reduce((total, grade) => total + grades[grade], 0);
    return {
        grades,
        graded,
        approvalRate: graded ? Math.round((approved / graded) * 100) : null,
        dropped: history.filter((classroom) => classroom.status === 'trancado').length,
        hoursBySemester: [...hours]
            .map(([semester, total]) => ({ semester, hours: total }))
            .toSorted((a, b) => a.semester.localeCompare(b.semester))
    };
}
