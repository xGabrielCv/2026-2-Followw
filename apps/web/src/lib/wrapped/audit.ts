import type { Classroom } from '#/queries/classrooms';

import type { PublicCourseMetrics } from './compare';
import type { WrappedAudit, WrappedAuditClassroom } from './types';

import { hasReliableAttendance, type YearClassroom } from './build';

/**
 * Números de entrada do Wrapped, turma a turma, para a pessoa conferir com o SIGAA. Só conta o
 * que já foi lido: não pede nada novo e fica no aparelho junto do resultado.
 */
export function buildAudit({
    today,
    listed,
    loaded,
    metrics
}: {
    today: string;
    listed: readonly Classroom[];
    loaded: readonly (YearClassroom & { incomplete: boolean })[];
    metrics: PublicCourseMetrics | null;
}): WrappedAudit {
    const classrooms = loaded.map((item, index): WrappedAuditClassroom => {
        const source = listed[index];
        // só vale a chamada até hoje e sem as marcações do aluno, como nos cartões
        const lessons = item.lessons.filter(
            (lesson) => lesson.occurred_on <= today && !lesson.marked
        );
        const registered = lessons.filter(
            (lesson) => lesson.status === 'presente' || lesson.status === 'falta'
        ).length;
        return {
            code: item.code,
            name: item.name,
            semester: item.semester,
            current: source?.current ?? false,
            status: source?.status ?? null,
            grade: item.grade,
            listedGrade: source?.grade ?? null,
            reportedGrade: source?.reported_grade ?? null,
            lessons: lessons.length,
            registered,
            notRegistered: lessons.filter((lesson) => lesson.status === 'nao_registrada').length,
            canceled: lessons.filter((lesson) => lesson.status === 'cancelada').length,
            students: item.students.length,
            cohortApproval: item.cohortApproval ?? null,
            reliableAttendance: hasReliableAttendance(lessons),
            incomplete: item.incomplete
        };
    });
    return { today, classrooms, publicMetrics: metrics };
}
