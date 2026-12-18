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
const percent = (value: string) => (value.endsWith('%') ? Number.parseInt(value, 10) / 100 : null);

/**
 * O Wrapped do período configurado está aberto agora? O painel define:
 * - abertura: `auto` (sempre), uma data, ou um percentual do último semestre do período;
 * - fechamento: `auto` (nunca), uma data, ou um percentual do semestre seguinte.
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

    const opened = isDate(opens)
        ? today >= opens
        : percent(opens) === null || !last
          ? true
          : semesterProgress(last, today) >= (percent(opens) ?? 0);
    const closed = isDate(closes)
        ? today > closes
        : percent(closes) === null || !next
          ? false
          : semesterProgress(next, today) >= (percent(closes) ?? 1) && today >= next.classes.start;
    return opened && !closed;
}
