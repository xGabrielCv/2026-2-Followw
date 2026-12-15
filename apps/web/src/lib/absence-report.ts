import type { ClassroomFrequency, Lesson, LessonMarkStatus } from '#/queries/classrooms';

import { lessonHours } from '#/lib/lesson-marks';

// Regra da UnB: reprova por falta (menção SR) quem passa de 25% da carga horária.
// Tudo aqui conta em horas-aula, como o SIGAA lança a frequência.
export type AbsenceUnit = 'dia' | 'hora';
export type AbsenceState = 'seguro' | 'atencao' | 'limite' | 'reprovado';

export interface WeekdayScenario {
    weekday: number;
    lessons: number;
    hours: number;
    /** Faltas totais se faltar a todas as aulas desse dia da semana até o fim. */
    absences: number;
    state: AbsenceState;
    /** Primeira aula em que passaria do limite; `null` se não passa. */
    failsOn: string | null;
}

export interface AbsenceReport {
    /** Carga horária da matéria, em horas-aula. */
    workload: number | null;
    /** Faltas que a turma comporta (25% da carga horária, arredondado para baixo). */
    limit: number | null;
    used: number;
    left: number | null;
    /** Horas-aula de uma aula comum desta turma. */
    lessonLength: number;
    upcomingLessons: number;
    upcomingHours: number;
    /** Quantas aulas inteiras ainda dá para perder sem reprovar. */
    skippableLessons: number | null;
    /** Horas-aula que ainda precisa assistir para não passar do limite. */
    mustAttendHours: number | null;
    mustAttendLessons: number | null;
    /** Faltas sobre a carga horária inteira (a conta da tabela da UnB). */
    percentOfWorkload: number | null;
    /** Frequência nas aulas já dadas. */
    attendance: number | null;
    state: AbsenceState;
    /** Se assistir todas as aulas que faltam. */
    best: { absences: number; percentOfWorkload: number | null };
    /** Se faltar a todas as aulas que faltam. */
    worst: { absences: number; percentOfWorkload: number | null; state: AbsenceState };
    weekdays: WeekdayScenario[];
}

export const maxAbsences = (workload: number | null | undefined) =>
    workload && workload > 0 ? Math.floor(workload / 4) : null;

const countable = (lesson: Lesson) => lesson.status !== 'cancelada';

const hoursOf = (lesson: Lesson) => lessonHours(lesson.start_time, lesson.end_time);

/** A duração mais comum entre as aulas (duas horas-aula é o usual); duas, sem aulas. */
export function typicalLength(lessons: Lesson[]): number {
    const counts = new Map<number, number>();
    for (const lesson of lessons) {
        const length = hoursOf(lesson);
        counts.set(length, (counts.get(length) ?? 0) + 1);
    }
    let best = 2;
    let top = 0;
    for (const [length, count] of counts) {
        if (count > top || (count === top && length > best)) {
            best = length;
            top = count;
        }
    }
    return best;
}

export function stateOf(left: number | null, lessonLength: number): AbsenceState {
    if (left === null) return 'seguro';
    if (left < 0) return 'reprovado';
    if (left === 0) return 'limite';
    return left <= lessonLength * 2 ? 'atencao' : 'seguro';
}

const percent = (absences: number, workload: number | null) =>
    workload ? Math.round((absences * 1000) / workload) / 10 : null;

// dia da semana de uma data AAAA-MM-DD, 0 = domingo
const weekdayOf = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00Z`).getUTCDay();

export function absenceReport(
    data: ClassroomFrequency,
    workload: number | null | undefined
): AbsenceReport {
    const hours = workload ?? null;
    const limit = data.max_absences ?? maxAbsences(hours);
    const used = data.totals?.absences ?? 0;
    const left = limit === null ? null : limit - used;
    const upcoming = data.upcoming
        .filter(countable)
        .toSorted((a, b) => a.occurred_on.localeCompare(b.occurred_on));
    const lessonLength = typicalLength([...upcoming, ...data.lessons.filter(countable)]);
    const upcomingHours = upcoming.reduce((sum, lesson) => sum + hoursOf(lesson), 0);
    const base = hours ?? (limit === null ? null : limit * 4);
    const state = stateOf(left, lessonLength);

    const weekdays = new Map<number, Lesson[]>();
    for (const lesson of upcoming) {
        const day = weekdayOf(lesson.occurred_on);
        weekdays.set(day, [...(weekdays.get(day) ?? []), lesson]);
    }
    const scenarios: WeekdayScenario[] = [...weekdays.entries()]
        .toSorted(([a], [b]) => a - b)
        .map(([weekday, lessons]) => {
            let running = used;
            let failsOn: string | null = null;
            for (const lesson of lessons) {
                running += hoursOf(lesson);
                if (limit !== null && running > limit && failsOn === null)
                    failsOn = lesson.occurred_on.slice(0, 10);
            }
            return {
                weekday,
                lessons: lessons.length,
                hours: running - used,
                absences: running,
                state: stateOf(limit === null ? null : limit - running, lessonLength),
                failsOn
            };
        });

    const worstAbsences = used + upcomingHours;
    return {
        workload: hours,
        limit,
        used,
        left,
        lessonLength,
        upcomingLessons: upcoming.length,
        upcomingHours,
        skippableLessons:
            left === null
                ? null
                : Math.min(upcoming.length, Math.max(0, Math.floor(left / lessonLength))),
        mustAttendHours: left === null ? null : Math.max(0, upcomingHours - Math.max(0, left)),
        mustAttendLessons:
            left === null
                ? null
                : Math.ceil(Math.max(0, upcomingHours - Math.max(0, left)) / lessonLength),
        percentOfWorkload: percent(used, base),
        attendance: data.totals?.percentage ?? null,
        state,
        best: { absences: used, percentOfWorkload: percent(used, base) },
        worst: {
            absences: worstAbsences,
            percentOfWorkload: percent(worstAbsences, base),
            state: stateOf(limit === null ? null : limit - worstAbsences, lessonLength)
        },
        weekdays: scenarios
    };
}

/** "E se eu faltar mais N aulas?": o que sobra depois dessas faltas. */
export function simulateExtra(report: AbsenceReport, extraLessons: number) {
    const absences = report.used + extraLessons * report.lessonLength;
    const left = report.limit === null ? null : report.limit - absences;
    return {
        absences,
        left,
        state: stateOf(left, report.lessonLength),
        percentOfWorkload: percent(
            absences,
            report.workload ?? (report.limit === null ? null : report.limit * 4)
        )
    };
}

export interface UnbRow {
    absences: number;
    percent: number;
    reproved: boolean;
}

/** A tabela de porcentagem de faltas da UnB para uma carga horária: de duas em duas horas-aula. */
export function unbTable(workload: number): UnbRow[] {
    const limit = Math.floor(workload / 4);
    const rows: UnbRow[] = [];
    for (let absences = 2; absences <= workload; absences += 2) {
        rows.push({
            absences,
            percent: Math.floor((absences * 100) / workload),
            reproved: absences > limit
        });
    }
    return rows;
}

export const WEEKDAYS = [
    'domingo',
    'segunda-feira',
    'terça-feira',
    'quarta-feira',
    'quinta-feira',
    'sexta-feira',
    'sábado'
] as const;

export interface Inconsistency {
    id: string;
    date: string;
    mine: LessonMarkStatus;
    sigaa: 'presente' | 'falta';
}

/**
 * Onde o que o aluno marcou não bate com a chamada que o professor já lançou no SIGAA.
 * `data` é a frequência do SIGAA pura, sem as marcações aplicadas.
 */
export function inconsistencies(
    data: ClassroomFrequency,
    marks: Record<string, LessonMarkStatus>
): Inconsistency[] {
    const found: Inconsistency[] = [];
    for (const lesson of data.lessons) {
        if (lesson.status !== 'presente' && lesson.status !== 'falta') continue;
        const mine = marks[lesson.id];
        if (!mine) continue;
        const absent = lesson.status === 'falta' || (lesson.absences ?? 0) > 0;
        const clash =
            mine === 'cancelada' ||
            (mine === 'presente' && absent) ||
            (mine === 'falta' && !absent);
        if (clash)
            found.push({
                id: lesson.id,
                date: lesson.occurred_on.slice(0, 10),
                mine,
                sigaa: absent ? 'falta' : 'presente'
            });
    }
    return found.toSorted((a, b) => a.date.localeCompare(b.date));
}
