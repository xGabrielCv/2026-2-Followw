import type { AgendaItem } from '#/lib/agenda';
import type { CalendarEntry } from '#/queries/events';

import { listSemesters } from '#/calendar';
import { agendaFor, entryLabel } from '#/lib/agenda';
import { titleCase } from '#/lib/profile';
import { addDays } from '#/lib/schedule';

/**
 * Agenda no formato iCalendar (RFC 5545), montada no aparelho para importar em outro calendário. Cada
 * aula vira um evento próprio: feriado e recesso já ficam de fora, sem regra de repetição para interpretar.
 * As observações pessoais dos lançamentos não vão no arquivo.
 */
export interface CalendarFileOptions {
    classrooms: AgendaItem[];
    entries: CalendarEntry[];
    from: string;
    now?: Date;
}

const encoder = new TextEncoder();
const MAX_LINE_BYTES = 75;

const escapeText = (value: string) =>
    value.replaceAll('\\', '\\\\').replace(/\r?\n/g, '\\n').replace(/[;,]/g, '\\$&');

/** Linha com mais de 75 bytes continua na próxima, começando com um espaço. */
function fold(line: string): string {
    const parts: string[] = [];
    let current = '';
    let size = 0;
    // por caractere, para não cortar um acento no meio
    for (const char of line) {
        const bytes = encoder.encode(char).length;
        if (size + bytes > MAX_LINE_BYTES) {
            parts.push(current);
            current = ' ';
            size = 1;
        }
        current += char;
        size += bytes;
    }
    return [...parts, current].join('\r\n');
}

const compact = (date: string) => date.replaceAll('-', '');
const stamp = (date: Date) => `${date.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
// Brasília é UTC-3 o ano todo desde o fim do horário de verão, em 2019
const utc = (date: string, time: string) => stamp(new Date(`${date}T${time.slice(0, 5)}:00-03:00`));

/** O último dia de aulas entre os semestres das turmas, se ainda não passou. */
export function lastClassDay(classrooms: AgendaItem[], from: string): string | null {
    const semesters = new Set(classrooms.map(({ semester }) => semester));
    const ends = listSemesters()
        .filter(({ semester, classes }) => semesters.has(semester) && classes.end >= from)
        .map(({ classes }) => classes.end);
    return ends.toSorted().at(-1) ?? null;
}

/** As aulas que ainda faltam, uma por dia e horário. */
export function remainingClasses(classrooms: AgendaItem[], from: string) {
    const last = lastClassDay(classrooms, from);
    const classes: { date: string; start: string; end: string; item: AgendaItem }[] = [];
    if (!last) return classes;
    for (let date = from; date <= last; date = addDays(date, 1))
        for (const { start, end, item } of agendaFor(date, classrooms).classes)
            classes.push({ date, start, end, item });
    return classes;
}

function classEvent(
    { date, start, end, item }: ReturnType<typeof remainingClasses>[number],
    now: string
) {
    return [
        'BEGIN:VEVENT',
        `UID:${escapeText(`${item.id}-${compact(date)}-${start.replace(':', '')}`)}@followw`,
        `DTSTAMP:${now}`,
        `DTSTART:${utc(date, start)}`,
        `DTEND:${utc(date, end)}`,
        `SUMMARY:${escapeText(titleCase(item.subject.name))}`,
        ...(item.room ? [`LOCATION:${escapeText(item.room)}`] : []),
        `DESCRIPTION:${escapeText(item.subject.code)}`,
        'END:VEVENT'
    ];
}

function entryEvent(entry: CalendarEntry, now: string) {
    const summary = entry.subject_code ? `${entry.title} (${entry.subject_code})` : entry.title;
    return [
        'BEGIN:VEVENT',
        `UID:${escapeText(entry.id)}@followw`,
        `DTSTAMP:${now}`,
        ...(entry.time
            ? [`DTSTART:${utc(entry.date, entry.time)}`]
            : [
                  `DTSTART;VALUE=DATE:${compact(entry.date)}`,
                  `DTEND;VALUE=DATE:${compact(addDays(entry.date, 1))}`
              ]),
        `SUMMARY:${escapeText(summary)}`,
        `DESCRIPTION:${escapeText(entryLabel(entry))}`,
        ...(entry.remind_days == null
            ? []
            : [
                  'BEGIN:VALARM',
                  'ACTION:DISPLAY',
                  `DESCRIPTION:${escapeText(summary)}`,
                  `TRIGGER:${entry.remind_days === 0 ? 'PT0S' : `-P${entry.remind_days}D`}`,
                  'END:VALARM'
              ]),
        'END:VEVENT'
    ];
}

export function buildCalendarFile({
    classrooms,
    entries,
    from,
    now = new Date()
}: CalendarFileOptions): string {
    const created = stamp(now);
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Followw UnB//Agenda//PT-BR',
        'CALSCALE:GREGORIAN',
        ...remainingClasses(classrooms, from).flatMap((item) => classEvent(item, created)),
        ...entries
            .filter(({ date }) => date >= from)
            .flatMap((entry) => entryEvent(entry, created)),
        'END:VCALENDAR',
        ''
    ]
        .map(fold)
        .join('\r\n');
}

// sem a matrícula no nome do arquivo
export const calendarFilename = (today: string) => `followw-agenda-${today}.ics`;
