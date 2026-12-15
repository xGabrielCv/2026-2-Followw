import { getCurrentSemester, getNoClassReason, listSemesters, upcomingEvents } from '#/calendar';
import { daysUntil } from '#/lib/agenda';

export interface SemesterStats {
    semester: string;
    name: string;
    /** O semestre ainda vai começar. */
    upcoming: boolean;
    /** Dias para começar (semestre futuro) ou 0. */
    daysToStart: number;
    percent: number;
    week: number;
    weeks: number;
    /** Dias corridos até o último dia de aulas. */
    daysToClassesEnd: number;
    /** Dias de aula (segunda a sábado, fora feriados e recessos) que ainda restam, contando hoje. */
    lessonDaysLeft: number;
    classesStart: string;
    classesEnd: string;
    periodEnd: string;
    next: Array<{ name: string; date: string; days: number }>;
}

const addDays = (date: string, days: number) =>
    new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Dias com aula entre `from` e `to`, inclusive: sem domingo, feriado ou recesso do calendário. */
export function lessonDaysBetween(from: string, to: string): number {
    let count = 0;
    for (let day = from; day <= to; day = addDays(day, 1)) {
        const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
        if (weekday !== 0 && !getNoClassReason(day)) count++;
    }
    return count;
}

/** O semestre de hoje (ou o próximo) em números, só com o calendário público. */
export function semesterStats(today: string): SemesterStats | undefined {
    const current = getCurrentSemester(new Date(`${today}T12:00:00-03:00`));
    if (!current) return undefined;
    const { start, end } = current.classes;
    const upcoming = today < start;
    const total = daysUntil(start, end) + 1;
    const elapsed = upcoming ? 0 : Math.min(total, Math.max(0, daysUntil(start, today) + 1));
    return {
        semester: current.semester,
        name: current.name,
        upcoming,
        daysToStart: upcoming ? daysUntil(today, start) : 0,
        percent: Math.round((elapsed / total) * 100),
        week: Math.ceil(elapsed / 7),
        weeks: Math.ceil(total / 7),
        daysToClassesEnd: Math.max(0, daysUntil(today, end)),
        lessonDaysLeft: today > end ? 0 : lessonDaysBetween(today < start ? start : today, end),
        classesStart: start,
        classesEnd: end,
        periodEnd: current.period.end,
        next: upcomingEvents(today, 3).map((event) => {
            const date = event.start_date >= today ? event.start_date : event.end_date;
            return { name: event.name, date, days: Math.max(0, daysUntil(today, date)) };
        })
    };
}

export const knownSemesters = () => listSemesters().length;
