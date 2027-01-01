// Início e fim de cada horário do SIGAA da UnB, por turno.
const SLOTS: Record<string, [string, string][]> = {
    M: [
        ['08:00', '08:55'],
        ['08:55', '09:50'],
        ['10:00', '10:55'],
        ['10:55', '11:50'],
        ['12:00', '12:55']
    ],
    T: [
        ['12:55', '13:50'],
        ['14:00', '14:55'],
        ['14:55', '15:50'],
        ['16:00', '16:55'],
        ['16:55', '17:50'],
        ['18:00', '18:55']
    ],
    N: [
        ['19:00', '19:50'],
        ['19:50', '20:40'],
        ['20:50', '21:40'],
        ['21:40', '22:30']
    ]
};

export const SCHEDULE_SLOTS = Object.values(SLOTS).flat();

interface TimeRange {
    start: string;
    end: string;
}

const intersects = (a: TimeRange, b: TimeRange) => a.start < b.end && a.end > b.start;

/** Mesmo dia e intervalos que se cruzam; horários colados não contam. */
export const overlaps = (a: ClassTime, b: ClassTime) => a.weekday === b.weekday && intersects(a, b);

/** Do primeiro ao último horário ocupado, com os vagos entre eles. */
export function visibleSlots(times: TimeRange[]) {
    const used = SCHEDULE_SLOTS.filter(([start, end]) =>
        times.some((time) => intersects({ start, end }, time))
    );
    const first = used[0]?.[0];
    const last = used.at(-1)?.[1];
    return SCHEDULE_SLOTS.filter(([start, end]) => first && last && start >= first && end <= last);
}

// Intervalo máximo entre blocos para juntá-los, como o T6 (até 18:55) e o N1 (a partir de 19:00).
const MERGE_GAP_MINUTES = 5;

export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export interface ClassTime extends TimeRange {
    /** 0 = domingo, como `Date.getDay()`. */
    weekday: number;
}

/** Cada sequência de horários seguidos: `14` são dois blocos, com o 2 e o 3 livres no meio. */
function slotRuns(shift: string, slots: string): TimeRange[] {
    const runs: (TimeRange & { last: number })[] = [];
    for (const slot of [...new Set(slots)].map(Number).toSorted((a, b) => a - b)) {
        const time = SLOTS[shift][slot - 1];
        if (!time) continue;
        const run = runs.at(-1);
        if (run && run.last === slot - 1) Object.assign(run, { end: time[1], last: slot });
        else runs.push({ start: time[0], end: time[1], last: slot });
    }
    return runs;
}

/** `35T23` -> terça e quinta, 14:00–15:50. No SIGAA, o dígito 2 é segunda-feira. */
export function parseSchedule(code: string | null | undefined): ClassTime[] {
    const times: ClassTime[] = [];
    for (const [, days, shift, slots] of (code ?? '').matchAll(/([1-7]+)([MTN])([1-6]+)/g))
        for (const { start, end } of slotRuns(shift, slots))
            for (const day of days) times.push({ weekday: Number(day) - 1, start, end });
    // Junta blocos colados no mesmo dia, como `M5T1` (12:00–13:50) e `T6N1` (18:00–19:50).
    const merged: ClassTime[] = [];
    for (const time of times.toSorted(
        (a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)
    )) {
        const last = merged.at(-1);
        if (
            last &&
            last.weekday === time.weekday &&
            minutesOf(time.start) - minutesOf(last.end) <= MERGE_GAP_MINUTES
        )
            last.end = last.end > time.end ? last.end : time.end;
        else merged.push(time);
    }
    return merged;
}

/** `11/01/2027` -> `2027-01-11`. */
const isoDate = (value: string) => value.split('/').toReversed().join('-');

/**
 * O horário que vale em `date`. A turma de verão muda de horário no meio, e o SIGAA manda os trechos
 * com as datas: `2M12 (11/01/2027 - 15/01/2027), 2M34 (18/01/2027 - 22/01/2027)`.
 */
export function scheduleOn(code: string | null | undefined, date: string): string {
    const parts = (code ?? '').split(/\((\d{2}\/\d{2}\/\d{4}) - (\d{2}\/\d{2}\/\d{4})\)/);
    // texto, início e fim de cada trecho; o que vem depois do último vale o período todo
    const valid = [parts.at(-1) ?? ''];
    for (let index = 0; index + 2 < parts.length; index += 3)
        if (isoDate(parts[index + 1]) <= date && date <= isoDate(parts[index + 2]))
            valid.push(parts[index]);
    return valid.join(' ').trim();
}

/** `35T23` -> `Ter, Qui · 14:00–15:50`. */
export function describeSchedule(code: string | null | undefined): string | undefined {
    const byRange = new Map<string, string[]>();
    for (const { weekday, start, end } of parseSchedule(code)) {
        const range = `${start}–${end}`;
        byRange.set(range, [...(byRange.get(range) ?? []), WEEKDAYS_SHORT[weekday]]);
    }
    if (byRange.size === 0) return code ?? undefined;
    return [...byRange].map(([range, days]) => `${days.join(', ')} · ${range}`).join(' | ');
}

export interface Day {
    /** `AAAA-MM-DD` */
    date: string;
    weekday: number;
}

const brasiliaFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
});

/** Data e hora de Brasília, para o SSR e o navegador concordarem. */
export function nowInBrasilia(now = new Date()): Day & { time: string } {
    const parts = Object.fromEntries(
        brasiliaFormat.formatToParts(now).map(({ type, value }) => [type, value])
    );
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    return {
        date,
        weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
        time: `${parts.hour}:${parts.minute}`
    };
}

/** `count` dias seguidos a partir de `start`. */
export function nextDays(start: string, count: number): Day[] {
    const base = new Date(`${start}T00:00:00Z`);
    return Array.from({ length: count }, (_, offset) => {
        const day = new Date(base);
        day.setUTCDate(base.getUTCDate() + offset);
        return { date: day.toISOString().slice(0, 10), weekday: day.getUTCDay() };
    });
}

/** `2026-10-14` + 7 -> `2026-10-21`. */
export function addDays(date: string, days: number): string {
    const day = new Date(`${date}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + days);
    return day.toISOString().slice(0, 10);
}

/** Segunda a sábado da semana de `date`; com `count = 7`, vai de segunda a domingo da mesma semana. */
export function weekDays(date: string, count = 6): Day[] {
    const monday = new Date(`${date}T00:00:00Z`);
    const day = monday.getUTCDay();
    const diff = count === 7 && day === 0 ? -6 : 1 - day;
    monday.setUTCDate(monday.getUTCDate() + diff);
    return nextDays(monday.toISOString().slice(0, 10), count);
}

export interface ScheduledClass<T> extends ClassTime {
    item: T;
    status: 'in_progress' | 'next' | 'normal';
}

export function currentAndNext<T extends { start: string; end: string }>(items: T[], time: string) {
    return {
        current: items.find((item) => item.start <= time && time < item.end),
        next: items.find((item) => item.start > time)
    };
}

/** Aulas de `date` em ordem; `time` (HH:MM) marca a aula em andamento e a próxima. */
export function classesOn<T extends { schedule?: string | null }>(
    items: T[],
    date: string,
    time?: string
): ScheduledClass<T>[] {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const classes = items
        .flatMap((item) =>
            parseSchedule(scheduleOn(item.schedule, date))
                .filter((slot) => slot.weekday === weekday)
                .map(({ start, end }): ScheduledClass<T> => ({
                    weekday,
                    start,
                    end,
                    item,
                    status: 'normal'
                }))
        )
        .toSorted((a, b) => a.start.localeCompare(b.start));

    if (time) {
        const { current, next } = currentAndNext(classes, time);
        if (current) current.status = 'in_progress';
        if (next) next.status = 'next';
    }
    return classes;
}

/** `70` -> `1h10`; `50` -> `50 min`. */
export function formatDuration(minutes: number) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${rest} min`;
    return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`;
}

// intervalos curtos, como a troca de sala entre horários, não aparecem
export const MIN_GAP_MINUTES = 15;

export interface DayOverview {
    count: number;
    minutes: number;
    start?: string;
    end?: string;
    /** Intervalo antes de cada aula (pelo índice), quando passa de 15 minutos. */
    gaps: (number | undefined)[];
    /** Minutos até a próxima aula, só quando `time` é informado. */
    nextIn?: number;
    finished: boolean;
}

/** Totais do dia: aulas, tempo em sala, primeiro e último horário e intervalos. */
export function dayOverview<T>(classes: ScheduledClass<T>[], time?: string): DayOverview {
    const gaps = classes.map((item, index) => {
        const previous = classes[index - 1];
        const gap = previous && minutesOf(item.start) - minutesOf(previous.end);
        return gap && gap >= MIN_GAP_MINUTES ? gap : undefined;
    });
    const next = time ? classes.find((item) => item.start > time) : undefined;
    return {
        count: classes.length,
        minutes: classes.reduce(
            (total, item) => total + minutesOf(item.end) - minutesOf(item.start),
            0
        ),
        start: classes[0]?.start,
        end: classes.reduce<string | undefined>(
            (last, item) => (!last || item.end > last ? item.end : last),
            undefined
        ),
        gaps,
        nextIn: next && time ? minutesOf(next.start) - minutesOf(time) : undefined,
        finished: Boolean(time && classes.length && classes.every((item) => item.end <= time))
    };
}

/** Minutos de aula por semana, somando os horários de todas as turmas. */
export function weeklyMinutes(items: { schedule?: string | null }[]) {
    return items
        .flatMap((item) => parseSchedule(item.schedule))
        .reduce((total, { start, end }) => total + minutesOf(end) - minutesOf(start), 0);
}
