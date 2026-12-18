import { getNoClassReason, getSemester } from '#/calendar';
import { parseSchedule } from '#/lib/schedule';

const MORNING_BEFORE = '08:30';
const NIGHT_FROM = '18:00';

const dayOf = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
};

/**
 * Aulas previstas cedo (antes das 8h30) e à noite (a partir das 18h) pelo horário das turmas e
 * pelo calendário acadêmico, até hoje. Feriados e recessos não contam.
 */
export function plannedSlotLessons(
    classrooms: { semester: string; schedule: string | null }[],
    today: string
) {
    let morning = 0;
    let night = 0;
    const daysBySemester = new Map<string, number[]>();
    for (const { semester, schedule } of classrooms) {
        const times = parseSchedule(schedule);
        if (!times.length) continue;
        let days = daysBySemester.get(semester);
        if (!days) {
            days = [];
            const classes = getSemester(semester)?.classes;
            if (classes) {
                const end = classes.end < today ? classes.end : today;
                const cursor = dayOf(classes.start);
                const last = dayOf(end);
                while (cursor <= last) {
                    const iso = cursor.toISOString().slice(0, 10);
                    if (!getNoClassReason(iso)) days.push(cursor.getTime());
                    cursor.setUTCDate(cursor.getUTCDate() + 1);
                }
            }
            daysBySemester.set(semester, days);
        }
        for (const time of times) {
            const count = days.filter((day) => new Date(day).getUTCDay() === time.weekday).length;
            if (time.start < MORNING_BEFORE) morning += count;
            if (time.start >= NIGHT_FROM) night += count;
        }
    }
    return { morning, night };
}
