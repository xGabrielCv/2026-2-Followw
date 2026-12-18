import type { WrappedPeriod } from './period';
import type { Grade, Wrapped } from './types';

export interface ProgressClassroom {
    semester: string;
    hours: number | null;
    grade: Grade | null;
    // cursando agora (sem menção ainda)
    current: boolean;
}

const PASSING = new Set<Grade>(['SS', 'MS', 'MM']);

const sum = (items: ProgressClassroom[]) =>
    items.reduce((total, item) => total + (item.hours ?? 0), 0);

/**
 * Integralização antes e depois do período, estimada no navegador a partir do que o SIGAA já
 * contou (`completed`) e das aprovações do período. As turmas em curso entram como previsão.
 */
export function estimateCourseProgress({
    workload,
    classrooms,
    period
}: {
    workload: { total: number; completed: number } | null;
    classrooms: ProgressClassroom[];
    period: WrappedPeriod;
}): Wrapped['courseProgress'] {
    if (!workload || workload.total <= 0) return null;
    const first = period.semesters.toSorted()[0];
    if (!first) return null;
    const inPeriod = classrooms.filter((item) => period.semesters.includes(item.semester));
    const approvedIn = sum(inPeriod.filter((item) => item.grade && PASSING.has(item.grade)));
    const approvedSince = sum(
        classrooms.filter((item) => item.semester >= first && item.grade && PASSING.has(item.grade))
    );
    const forecast = sum(inPeriod.filter((item) => item.current && item.grade === null));
    const start = Math.max(0, workload.completed - approvedSince);
    const end = Math.min(workload.total, start + approvedIn + forecast);
    if (end <= start) return null;
    const round = (hours: number) => Math.round((hours * 1000) / workload.total) / 10;
    return { start: round(start), end: round(end), hours: end - start };
}
