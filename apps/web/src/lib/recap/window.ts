/**
 * Quando o recap abre, que mês mostra e quais meses dá para rever (a mesma conta do painel).
 */

export interface RecapRules {
    mode: 'monthly' | 'dates' | 'always';
    /** Últimos dias do mês em que já abre (o último dia conta). */
    days_before: number;
    /** Dias do mês seguinte em que continua aberto. */
    days_after: number;
    periods?: { opens: string; closes: string; month?: string }[];
    /** Intervalos em que nunca abre (férias, por exemplo). */
    blocked?: { starts: string; ends: string }[];
    /** `auto` ou `AAAA-MM` fixo. */
    month: string;
    skip_months?: number[];
    /** Só abre em mês com aula do calendário acadêmico. */
    follow_calendar?: boolean;
    include_summer?: boolean;
    /** No último mês do semestre: fim do mês, fim das aulas ou uma data marcada. */
    semester_end?: 'month' | 'after_classes' | 'date';
    semester_ends?: { semester: string; opens: string; closes: string }[];
    history?: boolean;
    history_months?: number;
}

/** Período de aulas de um semestre. */
export interface Term {
    semester: string;
    start: string;
    end: string;
}

export interface RecapWindow {
    open: boolean;
    /** Mês resumido, `AAAA-MM`. */
    month: string;
}

export interface Opening {
    opens: string;
    closes: string;
    month: string;
}

const DAY_MS = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (day: string, days: number) => iso(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS);

export function shiftMonth(month: string, delta: number) {
    const [year = 1970, number = 1] = month.split('-').map(Number);
    return iso(Date.UTC(year, number - 1 + delta, 1)).slice(0, 7);
}

const lastDay = (month: string) => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** Semestres que valem para o recap: os de verão só se o painel pedir. */
export const recapTerms = (rules: RecapRules, terms: readonly Term[]) =>
    terms.filter((term) => rules.include_summer || !term.semester.endsWith('.4'));

export const hasClasses = (month: string, terms: readonly Term[]) =>
    terms.some((term) => term.start <= lastDay(month) && term.end >= `${month}-01`);

const skipped = (rules: RecapRules, month: string) =>
    Boolean(rules.skip_months?.includes(Number(month.slice(5))));

/** A abertura automática de um mês, ou `null` se ele não tem recap. */
export function openingOf(
    rules: RecapRules,
    month: string,
    terms: readonly Term[]
): Opening | null {
    const follow = rules.follow_calendar !== false;
    const valid = recapTerms(rules, terms);
    if (skipped(rules, month) || (follow && !hasClasses(month, valid))) return null;
    const length = rules.days_before + rules.days_after;
    const ending = follow ? valid.find((term) => term.end.startsWith(month)) : undefined;
    if (ending && rules.semester_end === 'after_classes') {
        const opens = addDays(ending.end, 1);
        return { month, opens, closes: addDays(opens, length - 1) };
    }
    if (ending && rules.semester_end === 'date') {
        const marked = rules.semester_ends?.find((item) => item.semester === ending.semester);
        if (marked) return { month, opens: marked.opens, closes: marked.closes };
    }
    const last = lastDay(month);
    return {
        month,
        opens: addDays(last, 1 - rules.days_before),
        closes: addDays(last, rules.days_after)
    };
}

const isBlocked = (rules: RecapRules, today: string) =>
    Boolean(rules.blocked?.some((item) => today >= item.starts && today <= item.ends));

/** Em datas marcadas, `auto` é o mês da abertura, ou o anterior se abrir na primeira quinzena. */
const monthOfPeriod = (opens: string, fixed = 'auto') => {
    if (fixed !== 'auto') return fixed;
    return Number(opens.slice(8, 10)) >= 15 ? opens.slice(0, 7) : shiftMonth(opens.slice(0, 7), -1);
};

/** As aberturas que ainda não terminaram, da mais próxima em diante. */
export function upcomingOpenings(
    rules: RecapRules,
    today: string,
    terms: readonly Term[],
    count = 12
): Opening[] {
    if (rules.mode === 'always') return [];
    if (rules.mode === 'dates') {
        return (rules.periods ?? [])
            .filter((period) => period.closes >= today)
            .map((period) => ({
                opens: period.opens,
                closes: period.closes,
                month: monthOfPeriod(period.opens, period.month)
            }))
            .toSorted((a, b) => a.opens.localeCompare(b.opens))
            .slice(0, count);
    }
    const openings: Opening[] = [];
    // uma data marcada pode cair meses depois do mês que ela resume
    for (let delta = -6; delta <= 30 && openings.length < count; delta += 1) {
        const opening = openingOf(rules, shiftMonth(today.slice(0, 7), delta), terms);
        if (opening && opening.closes >= today) openings.push(opening);
    }
    return openings.toSorted((a, b) => a.opens.localeCompare(b.opens));
}

export function recapWindow(
    rules: RecapRules,
    today: string,
    terms: readonly Term[],
    requested?: string
): RecapWindow {
    if (requested !== undefined) {
        return {
            month: requested,
            open: !isBlocked(rules, today) && historyMonths(rules, today, terms).includes(requested)
        };
    }
    const current = today.slice(0, 7);
    let open = false;
    let month = current;
    if (rules.mode === 'always') {
        open = true;
        if (rules.follow_calendar !== false) {
            const valid = recapTerms(rules, terms);
            const recent = Array.from({ length: 12 }, (_, index) =>
                shiftMonth(current, -index)
            ).find((item) => hasClasses(item, valid));
            month = recent ?? current;
        }
    } else {
        const now = upcomingOpenings(rules, today, terms).find((item) => item.opens <= today);
        if (now) {
            open = true;
            month = now.month;
        }
    }
    // nas datas marcadas o mês é o de cada período
    if (rules.mode !== 'dates' && rules.month !== 'auto') month = rules.month;
    if (skipped(rules, month) || isBlocked(rules, today)) open = false;
    return { open, month };
}

/** Meses que dá para rever no Perfil, do mais recente ao mais antigo. */
export function historyMonths(rules: RecapRules, today: string, terms: readonly Term[]): string[] {
    if (rules.history === false) return [];
    const current = today.slice(0, 7);
    const valid = recapTerms(rules, terms);
    const window = recapWindow(rules, today, terms);
    return Array.from({ length: rules.history_months ?? 12 }, (_, index) =>
        shiftMonth(current, -index)
    ).filter((month) => {
        if (skipped(rules, month) || !hasClasses(month, valid)) return false;
        if (month < current) return true;
        // o mês em curso só entra depois que o recap dele abriu
        if (window.open && window.month === month) return true;
        const opening = openingOf(rules, month, terms);
        return rules.mode === 'monthly' && opening !== null && opening.opens <= today;
    });
}
