import { getCurrentSemester } from '#/calendar';

/** O que o Wrapped cobre: um ano (`2026`, semestres .1 e .2) ou um semestre (`2026.2`). */
export interface WrappedPeriod {
    key: string;
    year: number;
    label: string;
    semesters: string[];
}

/**
 * O Wrapped por semestre (`2026.2`) fica desabilitado por enquanto: só existe o do ano,
 * que junta os semestres .1 e .2. Ligar aqui quando as cartas semestrais existirem.
 */
export const SEMESTRAL_WRAPPED = false;

const YEAR = /^(\d{4})$/;
const SEMESTER = /^(\d{4})\.([123])$/;

export function periodFromKey(key: string | null | undefined): WrappedPeriod | null {
    const year = key ? YEAR.exec(key) : null;
    if (year?.[1]) {
        return {
            key: year[1],
            year: Number(year[1]),
            label: year[1],
            semesters: [`${year[1]}.1`, `${year[1]}.2`]
        };
    }
    const semester = SEMESTRAL_WRAPPED && key ? SEMESTER.exec(key) : null;
    if (semester?.[1]) {
        return {
            key: `${semester[1]}.${semester[2]}`,
            year: Number(semester[1]),
            label: `${semester[1]}.${semester[2]}`,
            semesters: [`${semester[1]}.${semester[2]}`]
        };
    }
    return null;
}

/** Sem configuração do admin, o Wrapped é do ano do semestre em curso. */
export function defaultWrappedPeriod(now = new Date()): WrappedPeriod {
    const year = getCurrentSemester(now)?.semester.slice(0, 4) ?? String(now.getFullYear());
    return periodFromKey(year) ?? { key: year, year: Number(year), label: year, semesters: [] };
}

/** Anos e semestres em que a pessoa tem turma, do mais novo ao mais antigo. */
export function availablePeriods(semesters: readonly string[]): WrappedPeriod[] {
    const unique = [...new Set(semesters)].toSorted().toReversed();
    const years = [...new Set(unique.map((semester) => semester.slice(0, 4)))];
    return [...years, ...(SEMESTRAL_WRAPPED ? unique : [])]
        .map((key) => periodFromKey(key))
        .filter((period): period is WrappedPeriod => period !== null);
}

/** Texto do admin (`auto`, `2026` ou `2026.2`) para o período mostrado no cartão. */
export function configuredPeriod(setting: string | null | undefined, now = new Date()) {
    const value = setting?.trim();
    // um semestre salvo antes de o semestral ser desligado vale como o ano dele
    const key = SEMESTRAL_WRAPPED ? value : value?.slice(0, 4);
    return (key && key !== 'auto' ? periodFromKey(key) : null) ?? defaultWrappedPeriod(now);
}

export const wrappedYear = () => defaultWrappedPeriod().year;
