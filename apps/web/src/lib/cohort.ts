import type { CourseYearMetrics } from '#/queries/indicators';

function termIndex(value: string) {
    const [year, term] = value.split('.').map(Number);
    return Number.isFinite(year) && Number.isFinite(term) ? year * 2 + (term - 1) : null;
}

/** Semestres letivos regulares entre a entrada e o semestre atual ("2023.1" → "2024.1" = 2). */
export function semestersBetween(entry: string, current: string): number {
    const from = termIndex(entry);
    const to = termIndex(current);
    return from === null || to === null ? 0 : Math.max(0, to - from);
}

export interface PaceVersusFlow {
    /** horas que o fluxo espera de quem entrou no mesmo semestre que você */
    expectedHours: number;
    /** horas a mais (positivo) ou a menos (negativo) em relação ao esperado */
    deltaHours: number;
    /** em matérias de 60h */
    deltaSubjects: number;
    status: 'na-frente' | 'no-ritmo' | 'atras';
}

/**
 * Compara o que você já concluiu com o que o fluxo prevê para o tempo desde a entrada: o curso
 * tem `idealSemesters` semestres e distribui a carga obrigatória igualmente entre eles.
 */
export function paceVersusFlow(
    hoursDone: number,
    hoursTotal: number,
    elapsed: number,
    idealSemesters: number
): PaceVersusFlow | null {
    if (hoursTotal <= 0 || idealSemesters <= 0) return null;
    const expectedHours = Math.min(
        hoursTotal,
        Math.round((hoursTotal * elapsed) / idealSemesters / 30) * 30
    );
    const deltaHours = hoursDone - expectedHours;
    return {
        expectedHours,
        deltaHours,
        deltaSubjects: Math.round(deltaHours / 60),
        status: Math.abs(deltaHours) < 30 ? 'no-ritmo' : deltaHours > 0 ? 'na-frente' : 'atras'
    };
}

/**
 * Alguns anos da fonte (Anuário do DPO) trazem números que não fecham: 3 ingressantes e 944
 * matriculados, ou mais formados que o dobro dos ingressantes, ou taxa de sucesso acima de 100%
 * (que a API descarta). Esses anos não entram nas somas e aparecem como inconsistentes.
 */
export function inconsistent(row: CourseYearMetrics): boolean {
    // a API já confere ingresso x formados (ingresso conjunto, como o ABI, deixa de fechar)
    if (row.confiavel === false) return true;
    const entrants = row.ingressantes ?? 0;
    if (entrants <= 0) return false;
    const graduates = row.concluintes ?? 0;
    return (
        graduates > 2 * entrants ||
        (row.matriculados ?? 0) > 15 * entrants ||
        (graduates > 0 && row.taxa_sucesso == null)
    );
}

export interface CohortSummary {
    entryYear: number;
    /** linhas dos anos desde a entrada, da mais antiga para a mais nova */
    rows: CourseYearMetrics[];
    entryRow: CourseYearMetrics | null;
    /** o ano de entrada existe na fonte, mas os números não fecham */
    entryInconsistent: boolean;
    /** anos da fonte com números consistentes */
    trusted: CourseYearMetrics[];
    /** formados no curso, somando todas as turmas, desde o ano da entrada */
    graduatesSince: number | null;
    /** trancados e desvinculados no último ano disponível */
    latest: CourseYearMetrics | null;
}

const sum = (values: (number | null | undefined)[]) => {
    const known = values.filter((value): value is number => typeof value === 'number');
    return known.length > 0 ? known.reduce((total, value) => total + value, 0) : null;
};

/** Números públicos do curso desde o ano em que você entrou (o DPO não acompanha turma a turma). */
export function cohortSummary(
    entry: string | null,
    history: CourseYearMetrics[]
): CohortSummary | null {
    const entryYear = Number(entry?.split('.')[0]);
    if (!Number.isFinite(entryYear) || history.length === 0) return null;
    const rows = history.filter((item) => item.ano >= entryYear).toSorted((a, b) => a.ano - b.ano);
    // o ano preliminar do Anuário ainda pode mudar: aparece, mas não entra nas somas
    const trusted = rows.filter((item) => !inconsistent(item) && !item.preliminar);
    const entryRow = rows.find((item) => item.ano === entryYear) ?? null;
    return {
        entryYear,
        rows,
        trusted,
        entryRow: entryRow && !inconsistent(entryRow) ? entryRow : null,
        entryInconsistent: entryRow !== null && inconsistent(entryRow),
        graduatesSince: sum(trusted.map((item) => item.concluintes)),
        latest: trusted.at(-1) ?? null
    };
}
