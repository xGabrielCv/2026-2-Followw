/**
 * O resumo do mês, calculado no aparelho. O que vem do horário e do calendário existe sempre; a
 * presença só entra quando há chamada lançada o bastante.
 */
import { getNoClassReason, getSemester } from '#/calendar';
import { shiftMonth } from '#/lib/recap/window';
import { parseSchedule } from '#/lib/schedule';
import { attendanceOf, type LessonInput } from '#/lib/wrapped/build';

export interface RecapClassroom {
    name: string;
    semester: string;
    schedule: string | null;
}

export interface Recap {
    month: string;
    subjects: { name: string; hours: number }[];
    days: number;
    hours: number;
    /** 0 = domingo. */
    busiestWeekday: number | null;
    shifts: { morning: number; afternoon: number; night: number };
    holidays: string[];
    attendance: { percentage: number; presences: number; absences: number } | null;
}

const DAY_MS = 86_400_000;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Dias do mês, até hoje. */
function daysOf(month: string, today: string) {
    const days: string[] = [];
    const end = Date.parse(`${shiftMonth(month, 1)}-01T00:00:00Z`);
    for (let time = Date.parse(`${month}-01T00:00:00Z`); time < end; time += DAY_MS) {
        const day = new Date(time).toISOString().slice(0, 10);
        if (day <= today) days.push(day);
    }
    return days;
}

export function buildRecap({
    classrooms,
    lessons,
    month,
    today,
    minLessons,
    minDays = 1
}: {
    classrooms: readonly RecapClassroom[];
    lessons: readonly LessonInput[];
    month: string;
    today: string;
    minLessons: number;
    minDays?: number;
}): Recap | null {
    const monthDays = daysOf(month, today);
    const perSubject = new Map<string, number>();
    const perWeekday = new Map<number, number>();
    const shifts = { morning: 0, afternoon: 0, night: 0 };
    const attended = new Set<string>();
    const holidays = new Set<string>();
    let total = 0;
    for (const { name, semester, schedule } of classrooms) {
        const classes = getSemester(semester)?.classes;
        const times = parseSchedule(schedule);
        if (!classes || !times.length) continue;
        for (const day of monthDays) {
            if (day < classes.start || day > classes.end) continue;
            const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
            const ofDay = times.filter((time) => time.weekday === weekday);
            if (!ofDay.length) continue;
            const reason = getNoClassReason(day);
            if (reason) {
                holidays.add(reason);
                continue;
            }
            for (const time of ofDay) {
                const hours = (minutes(time.end) - minutes(time.start)) / 60;
                total += hours;
                attended.add(day);
                perSubject.set(name, (perSubject.get(name) ?? 0) + hours);
                perWeekday.set(weekday, (perWeekday.get(weekday) ?? 0) + hours);
                if (time.start < '12:00') shifts.morning += hours;
                else if (time.start < '18:00') shifts.afternoon += hours;
                else shifts.night += hours;
            }
        }
    }
    if (!total || attended.size < minDays) return null;
    const summary = attendanceOf(
        lessons.filter(
            (lesson) =>
                lesson.occurred_on.startsWith(month) && lesson.occurred_on.slice(0, 10) <= today
        )
    )?.summary;
    return {
        month,
        subjects: [...perSubject]
            .map(([name, hours]) => ({ name, hours: Math.round(hours) }))
            .toSorted((a, b) => b.hours - a.hours || a.name.localeCompare(b.name)),
        days: attended.size,
        hours: Math.round(total),
        busiestWeekday: [...perWeekday].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? null,
        shifts: {
            morning: Math.round(shifts.morning),
            afternoon: Math.round(shifts.afternoon),
            night: Math.round(shifts.night)
        },
        holidays: [...holidays],
        attendance:
            summary && summary.lessons >= minLessons
                ? {
                      percentage: summary.percentage,
                      presences: summary.presences,
                      absences: summary.absences
                  }
                : null
    };
}

export function monthLabel(month: string) {
    const label = new Intl.DateTimeFormat('pt-BR', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(new Date(`${month}-01T00:00:00Z`));
    return label.charAt(0).toUpperCase() + label.slice(1);
}
