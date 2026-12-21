import type { Classroom } from '#/queries/classrooms';
import type { CourseCurriculum, CurriculumSubject } from '#/queries/curriculum';

import { approvedCodes, effectiveEquivalences, type Requirements } from '#/queries/subjects';

export type CompletedSubjectHours = Record<string, { hours?: number | null }>;

/** Monta o mapa de matérias concluídas (turmas aprovadas + histórico/marcações locais). */
export function buildCompletedMap(
    history: Classroom[] | undefined,
    extraCodes?: ReadonlySet<string>
): CompletedSubjectHours {
    const approved = new Set(approvedCodes(history ?? []));
    for (const code of extraCodes ?? []) approved.add(code);
    const hoursByCode = new Map<string, number>();
    for (const classroom of history ?? []) {
        const hours = classroom.subject.hours;
        if (hours != null && Number.isFinite(hours) && hours > 0) {
            hoursByCode.set(classroom.subject.code, hours);
        }
    }
    const result: CompletedSubjectHours = {};
    for (const code of approved) {
        result[code] = { hours: hoursByCode.get(code) ?? null };
    }
    return result;
}

export type MatrixCategory = 'mandatory' | 'optional' | 'complementary' | 'free';

export interface EstimatedProgressBreakdown {
    completed: number;
    total: number;
    percentage: number;
    sigaaRounded: number;
    required: { mandatory: number; optional: number; complementary: number };
    done: { mandatory: number; optional: number; complementary: number; free: number };
    pending: { mandatory: number; optional: number; complementary: number; total: number };
}

/** Classifica um código de disciplina segundo os componentes e equivalências de uma matriz. */
export function matrixSubjectCategory(
    matrix: CourseCurriculum | null | undefined,
    code: string
): MatrixCategory | null {
    if (!matrix) return null;
    const normalized = code.trim().toUpperCase();
    const matches = (subject: CurriculumSubject) =>
        subject.code.trim().toUpperCase() === normalized ||
        [...(subject.equivalences ?? []), ...(subject.specific_equivalences ?? [])].some(
            (group) => group.length === 1 && group[0].code.trim().toUpperCase() === normalized
        );

    if (matrix.periods.filter((p) => p.period > 0).some((p) => p.subjects.some(matches)))
        return 'mandatory';
    if (matrix.periods.filter((p) => p.period === 0).some((p) => p.subjects.some(matches)))
        return 'optional';
    if (matrix.complementary.some(matches)) return 'complementary';
    return 'free';
}

/** Estima a integralização detalhada do estudante em qualquer matriz curricular (ativa ou histórica). */
export function estimatedProgressBreakdown(
    matrix: CourseCurriculum,
    completed: CompletedSubjectHours
): EstimatedProgressBreakdown | null {
    const total = matrix.total_workload;
    const required = matrix.required_workload;
    if (!total || total <= 0 || required == null || required < 0) return null;
    const complementary = matrix.complementary_min_workload ?? 0;
    const optional = matrix.optional_min_workload ?? Math.max(0, total - required - complementary);
    const freeLimit = matrix.elective_max_workload ?? 0;
    if (optional < 0 || complementary < 0 || freeLimit < 0) return null;

    const available = new Set(Object.keys(completed).map((code) => code.trim().toUpperCase()));
    const hoursLookup = new Map<string, number | null>(
        Object.entries(completed).map(([code, entry]) => [
            code.trim().toUpperCase(),
            entry?.hours ?? null
        ])
    );
    const listed = new Set<string>();

    function credit(subjects: CurriculumSubject[]) {
        let credited = 0;
        const unmatched: { code: string; hours?: number | null; groups: Requirements }[] = [];
        for (const subject of subjects) {
            const code = subject.code.trim().toUpperCase();
            if (listed.has(code)) continue;
            listed.add(code);
            if (available.delete(code)) credited += subject.hours ?? hoursLookup.get(code) ?? 0;
            else
                unmatched.push({
                    code,
                    hours: subject.hours,
                    groups: effectiveEquivalences(subject)
                });
        }
        // Prioriza matérias com menos alternativas para evitar consumir equivalentes escassas cedo.
        unmatched.sort((a, b) => a.groups.length - b.groups.length);
        for (const subject of unmatched) {
            const group = subject.groups.find(
                (codes) =>
                    codes.length > 0 &&
                    codes.every(({ code }) => available.has(code.trim().toUpperCase()))
            );
            if (!group) continue;
            const eqHours =
                subject.hours ??
                group.reduce(
                    (sum, { code }) => sum + (hoursLookup.get(code.trim().toUpperCase()) ?? 0),
                    0
                );
            if (!eqHours) continue;
            for (const { code } of group) available.delete(code.trim().toUpperCase());
            credited += eqHours;
        }
        return credited;
    }

    const mandatoryHours = credit(
        matrix.periods.filter((p) => p.period > 0).flatMap((p) => p.subjects)
    );
    const optionalHours = credit(
        matrix.periods.filter((p) => p.period === 0).flatMap((p) => p.subjects)
    );
    const complementaryHours = credit(matrix.complementary);
    let freeHours = 0;
    for (const code of available) freeHours += hoursLookup.get(code) ?? 0;

    // Quando os mínimos não somam a carga total, optativas extras preenchem o saldo.
    const optionalCap = Math.max(optional, total - required - complementary);
    const mandatoryDone = Math.min(required, mandatoryHours);
    const freeApplied = Math.min(freeLimit, freeHours);
    const optionalDone = Math.min(optionalCap, optionalHours + freeApplied);
    const complementaryDone = Math.min(complementary, complementaryHours);
    const done = Math.min(total, mandatoryDone + optionalDone + complementaryDone);

    const pendingMandatory = Math.max(0, required - mandatoryDone);
    const pendingOptional = Math.max(0, optionalCap - optionalDone);
    const pendingComplementary = Math.max(0, complementary - complementaryDone);

    const percentage = (done / total) * 100;
    return {
        completed: done,
        total,
        percentage,
        sigaaRounded: Math.min(100, Math.round(percentage)),
        required: { mandatory: required, optional: optionalCap, complementary },
        done: {
            mandatory: mandatoryDone,
            optional: optionalDone,
            complementary: complementaryDone,
            free: freeApplied
        },
        pending: {
            mandatory: pendingMandatory,
            optional: pendingOptional,
            complementary: pendingComplementary,
            total: Math.max(0, total - done)
        }
    };
}

/** Estima a integralização do estudante em qualquer matriz curricular (ex.: outro curso). */
export function estimatedProgress(matrix: CourseCurriculum, completed: CompletedSubjectHours) {
    const breakdown = estimatedProgressBreakdown(matrix, completed);
    if (!breakdown) return null;
    return {
        completed: breakdown.completed,
        total: breakdown.total,
        percentage: breakdown.percentage
    };
}
