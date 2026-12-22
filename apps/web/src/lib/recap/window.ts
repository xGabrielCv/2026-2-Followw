/** Quando o recap mensal abre e qual mês ele resume (a mesma conta do painel). */

export interface RecapRules {
    mode: 'monthly' | 'dates' | 'always';
    start_day: number;
    duration_days: number;
    periods?: { opens: string; closes: string; month?: string }[];
    /** `auto` ou `AAAA-MM` fixo. */
    month: string;
    skip_months?: number[];
}

export interface RecapWindow {
    open: boolean;
    /** Mês resumido, `AAAA-MM`. */
    month: string;
}

const DAY_MS = 86_400_000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

export function shiftMonth(month: string, delta: number) {
    const [year = 1970, number = 1] = month.split('-').map(Number);
    return iso(Date.UTC(year, number - 1 + delta, 1)).slice(0, 7);
}

/** Abrindo na primeira quinzena, o resumo é do mês que acabou. */
const monthOfOpening = (opens: string) =>
    Number(opens.slice(8, 10)) >= 15 ? opens.slice(0, 7) : shiftMonth(opens.slice(0, 7), -1);

export function recapWindow(rules: RecapRules, today: string): RecapWindow {
    const current = today.slice(0, 7);
    let open = false;
    let month = current;
    if (rules.mode === 'always') open = true;
    else if (rules.mode === 'dates') {
        const period = rules.periods?.find((item) => today >= item.opens && today <= item.closes);
        if (period) {
            open = true;
            const fixed = period.month ?? 'auto';
            month = fixed === 'auto' ? monthOfOpening(period.opens) : fixed;
        }
    } else {
        // a janela que começou no mês passado pode ainda estar aberta
        for (const start of [current, shiftMonth(current, -1)]) {
            const opens = `${start}-${String(rules.start_day).padStart(2, '0')}`;
            const closes = iso(
                Date.parse(`${opens}T00:00:00Z`) + (rules.duration_days - 1) * DAY_MS
            );
            if (today < opens || today > closes) continue;
            open = true;
            month = monthOfOpening(opens);
            break;
        }
    }
    // nas datas marcadas o mês é o de cada período
    if (rules.mode !== 'dates' && rules.month !== 'auto') month = rules.month;
    if (rules.skip_months?.includes(Number(month.slice(5)))) open = false;
    return { open, month };
}
