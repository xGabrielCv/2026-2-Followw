import { getCurrentSemester } from '#/calendar';

/** O que o Wrapped cobre: um ano (`2026`, semestres .1 e .2) ou um semestre (`2026.2`). */
export interface WrappedPeriod {
    key: string;
    year: number;
    label: string;
    semesters: string[];
}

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
    const semester = key ? SEMESTER.exec(key) : null;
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
    return [...years, ...unique]
        .map((key) => periodFromKey(key))
        .filter((period): period is WrappedPeriod => period !== null);
}

/** Texto do admin (`auto`, `2026` ou `2026.2`) para o período mostrado no cartão. */
export function configuredPeriod(setting: string | null | undefined, now = new Date()) {
    const value = setting?.trim();
    return (value && value !== 'auto' ? periodFromKey(value) : null) ?? defaultWrappedPeriod(now);
}

export const wrappedYear = () => defaultWrappedPeriod().year;
