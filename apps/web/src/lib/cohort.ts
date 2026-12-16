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
 * O ingresso do ano não fecha com o resto do curso: nos cursos de ingresso conjunto (as
 * engenharias do Gama, por exemplo) os ingressantes ficam numa linha da área básica e o curso
 * aparece com 3 ingressantes e 944 matriculados. Só os ingressantes e a razão formados por
 * ingressante perdem o sentido; formados, ativos, trancados e desligados continuam valendo e
 * aparecem sempre.
 */
export function entryUnreliable(row: CourseYearMetrics): boolean {
    // a API já confere ingresso x formados e ativos
    if (row.confiavel != null) return !row.confiavel;
    const entrants = row.ingressantes ?? 0;
    if (entrants <= 0) return false;
    return (row.concluintes ?? 0) > 2 * entrants || (row.matriculados ?? 0) > 15 * entrants;
}

export interface AreaNumbers {
    /** nome da área básica (ex.: "Engenharia") */
    name: string;
    courses: number;
    entrants: number | null;
    graduates: number | null;
    rate: number | null;
}

/** Ingresso conjunto: os números da área básica inteira, quando a fonte traz. */
export function areaOf(row: CourseYearMetrics | null | undefined): AreaNumbers | null {
    if (!row?.area) return null;
    return {
        name: row.area,
        courses: row.cursos_area ?? 0,
        entrants: row.ingressantes_area ?? null,
        graduates: row.concluintes_area ?? null,
        rate: row.taxa_sucesso_area ?? null
    };
}

export interface CohortSummary {
    entryYear: number;
    /** linhas dos anos desde a entrada, da mais antiga para a mais nova (todas, sempre) */
    rows: CourseYearMetrics[];
    entryRow: CourseYearMetrics | null;
    /** o ano de entrada existe na fonte, mas o ingresso dele não fecha com o curso */
    entryInconsistent: boolean;
    /** anos já fechados (a edição preliminar do Anuário ainda pode mudar) */
    trusted: CourseYearMetrics[];
    /** formados no curso, somando todas as turmas, desde o ano da entrada */
    graduatesSince: number | null;
    /** o último ano fechado com números (ou o último, se só houver preliminar) */
    latest: CourseYearMetrics | null;
    /** o ano mais novo da fonte, mesmo preliminar */
    newest: CourseYearMetrics | null;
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
    // o ano preliminar aparece na tabela, mas não entra nas somas
    const trusted = rows.filter((item) => !item.preliminar);
    const entryRow = rows.find((item) => item.ano === entryYear) ?? null;
    return {
        entryYear,
        rows,
        trusted,
        entryRow,
        entryInconsistent: entryRow !== null && entryUnreliable(entryRow),
        // formados são contados por linha de curso: ingresso conjunto não os atrapalha
        graduatesSince: sum(trusted.map((item) => item.concluintes)),
        latest: trusted.at(-1) ?? rows.at(-1) ?? null,
        newest: rows.at(-1) ?? null
    };
}
