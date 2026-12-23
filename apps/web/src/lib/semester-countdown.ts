import type { SemesterCalendar } from '#/calendar';

export interface UpcomingClasses {
    semester: string;
    summer: boolean;
    days: number;
    start: string;
    end: string;
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Quando nenhum período de aulas está em andamento, o próximo a começar (regular ou verão). */
export function upcomingClasses(
    today: string,
    semesters: readonly SemesterCalendar[]
): UpcomingClasses | undefined {
    if (semesters.some(({ classes }) => classes.start <= today && today <= classes.end))
        return undefined;
    const next = semesters
        .filter(({ classes }) => classes.start > today)
        .toSorted((a, b) => a.classes.start.localeCompare(b.classes.start))[0];
    if (!next) return undefined;
    return {
        semester: next.semester,
        summer: next.semester.endsWith('.4'),
        days: dayNumber(next.classes.start) - dayNumber(today),
        start: next.classes.start,
        end: next.classes.end
    };
}

export function countdownText({ days, summer }: UpcomingClasses): string {
    const classes = summer ? 'aulas de verão' : 'aulas';
    return `${days} ${days === 1 ? 'dia' : 'dias'} até o início das ${classes}`;
}
