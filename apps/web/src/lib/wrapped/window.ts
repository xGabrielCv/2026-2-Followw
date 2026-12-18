import type { SemesterCalendar } from '#/calendar';

import type { WrappedPeriod } from './period';

const DAY = 86_400_000;
const days = (from: string, to: string) =>
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Quanto das aulas do semestre já passou em `today`, de 0 a 1. */
export function semesterProgress(semester: SemesterCalendar, today: string) {
    const total = Math.max(1, days(semester.classes.start, semester.classes.end) + 1);
    const elapsed = days(semester.classes.start, today) + 1;
    return Math.min(1, Math.max(0, elapsed / total));
}

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
/** `98%` (do semestre padrão) ou `98%@2026.2` (de um semestre escolhido): fração e semestre pedido. */
function parsePercent(value: string): { fraction: number; semester: string | null } | null {
    const match = /^(\d{1,3})%(?:@(\d{4}\.\d))?$/.exec(value);
    return match ? { fraction: Number(match[1]) / 100, semester: match[2] ?? null } : null;
}

/** Primeiro dia (AAAA-MM-DD) em que `semesterProgress` chega a `fraction`. */
export function dateAtProgress(semester: SemesterCalendar, fraction: number) {
    const total = Math.max(1, days(semester.classes.start, semester.classes.end) + 1);
    const offset = Math.max(0, Math.ceil(fraction * total) - 1);
    return new Date(Date.parse(`${semester.classes.start}T00:00:00Z`) + offset * DAY)
        .toISOString()
        .slice(0, 10);
}

/**
 * O Wrapped do período configurado está aberto agora? O painel define:
 * - abertura: `auto` (sempre), uma data, ou um percentual (`98%` do último semestre do período,
 *   ou `98%@2026.2` de um semestre escolhido);
 * - fechamento: `auto` (nunca), uma data, ou um percentual (`10%` do semestre regular seguinte,
 *   que ignora o de férias, ou `10%@2027.1` de um escolhido).
 * Sem o calendário do semestre citado, a regra de percentual não impede nada.
 */
export function wrappedIsOpen({
    opens,
    closes,
    period,
    semesters,
    today
}: {
    opens: string;
    closes: string;
    period: WrappedPeriod;
    semesters: readonly SemesterCalendar[];
    today: string;
}) {
    const last = semesters.find((item) => item.semester === period.semesters.at(-1));
    const next = last
        ? semesters
              .filter(
                  (item) => /\.[12]$/.test(item.semester) && item.classes.start > last.classes.end
              )
              .toSorted((a, b) => a.classes.start.localeCompare(b.classes.start))[0]
        : undefined;

    const openRule = parsePercent(opens);
    const closeRule = parsePercent(closes);
    const openOn = openRule?.semester
        ? semesters.find((item) => item.semester === openRule.semester)
        : last;
    const closeOn = closeRule?.semester
        ? semesters.find((item) => item.semester === closeRule.semester)
        : next;

    const opened = isDate(opens)
        ? today >= opens
        : !openRule || !openOn
          ? true
          : semesterProgress(openOn, today) >= openRule.fraction;
    const closed = isDate(closes)
        ? today > closes
        : !closeRule || !closeOn
          ? false
          : semesterProgress(closeOn, today) >= closeRule.fraction &&
            today >= closeOn.classes.start;
    return opened && !closed;
}
