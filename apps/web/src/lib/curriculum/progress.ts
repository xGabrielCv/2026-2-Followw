import type { Classroom } from '#/queries/classrooms';
import type { CourseCurriculum, CurriculumSubject } from '#/queries/curriculum';

import { approvedCodes } from '#/queries/subjects';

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

/** Estima a integralização do estudante em qualquer matriz curricular (ex.: outro curso). */
export function estimatedProgress(matrix: CourseCurriculum, completed: CompletedSubjectHours) {
    const {
        total_workload: total,
        required_workload: required,
        optional_min_workload: optional,
        complementary_min_workload: complementary,
        elective_max_workload: freeLimit
    } = matrix;
    if (
        !total ||
        required == null ||
        optional == null ||
        complementary == null ||
        freeLimit == null
    )
        return null;

    const available = new Set(Object.keys(completed));
    const listed = new Set<string>();

    function credit(subjects: CurriculumSubject[]) {
        let credited = 0;
        const unmatched: CurriculumSubject[] = [];
        for (const subject of subjects) {
            const { code } = subject;
            if (listed.has(code)) continue;
            listed.add(code);
            if (available.delete(code)) credited += subject.hours ?? completed[code]?.hours ?? 0;
            else unmatched.push(subject);
        }
        for (const subject of unmatched) {
            const group = subject.equivalences?.find(
                (codes) => codes.length > 0 && codes.every(({ code }) => available.has(code))
            );
            if (!group || !subject.hours) continue;
            for (const { code } of group) available.delete(code);
            credited += subject.hours;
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
    for (const code of available) freeHours += completed[code]?.hours ?? 0;

    // Quando os mínimos não somam a carga total, optativas extras preenchem o saldo.
    const optionalCap = Math.max(optional, total - required - complementary);
    const credited = Math.min(
        total,
        Math.min(required, mandatoryHours) +
            Math.min(optionalCap, optionalHours + Math.min(freeLimit, freeHours)) +
            Math.min(complementary, complementaryHours)
    );
    return { completed: credited, total, percentage: (credited / total) * 100 };
}
