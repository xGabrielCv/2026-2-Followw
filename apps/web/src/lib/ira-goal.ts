import type { Grade } from '#/lib/academic-simulation';

import { gradeWeights } from '#/lib/academic-simulation';

const GRADES: Grade[] = ['SS', 'MS', 'MM', 'MI', 'II', 'SR'];
const MAX_PERIOD = 6;

export const MAX_IRA = 5;

/** Peso de uma disciplina no IRA: carga horária vezes o período do curso (no máximo 6). */
export const iraWeight = (hours: number, period: number) => hours * Math.min(period, MAX_PERIOD);

export interface GoalInput {
    /** IRA desejado, de 0 a 5. */
    target: number;
    /** Soma dos pontos e dos pesos já consolidados (com as menções simuladas). */
    points: number;
    weight: number;
    /** Peso das disciplinas do semestre atual que ainda estão sem menção. */
    currentWeight: number;
    /** Semestres inteiros ainda por vir, cada um com `hours` horas. */
    futureSemesters: number;
    futureHours: number;
    /** Período do curso no semestre atual; define o peso dos próximos. */
    period: number;
}

export interface GoalResult {
    status: 'atingida' | 'possivel' | 'impossivel' | 'sem-disciplinas';
    /** Peso médio que as menções restantes precisam ter, de 0 a 5. */
    requiredAverage: number | null;
    /** A menor menção que, tirada em tudo que falta, alcança a meta. */
    grade: Grade | null;
    /** IRA se todas as disciplinas que faltam saírem com cada menção. */
    byGrade: Array<{ grade: Grade; ira: number; reaches: boolean }>;
    freeWeight: number;
    /** Melhor IRA possível tirando SS em tudo que falta. */
    ceiling: number | null;
    currentOnly: { status: GoalResult['status']; grade: Grade | null } | null;
}

/** O peso da menor menção igual ou acima da média pedida. */
export function gradeFor(average: number): Grade | null {
    return GRADES.toReversed().find((grade) => gradeWeights[grade] >= average - 1e-9) ?? null;
}

function futureWeight(input: GoalInput) {
    let total = 0;
    for (let index = 1; index <= input.futureSemesters; index++)
        total += iraWeight(input.futureHours, input.period + index);
    return total;
}

function solve(input: GoalInput, free: number): Omit<GoalResult, 'currentOnly' | 'byGrade'> {
    const { target, points, weight } = input;
    const now = weight > 0 ? points / weight : null;
    const ceiling = weight + free > 0 ? (points + MAX_IRA * free) / (weight + free) : null;
    if (now !== null && now >= target - 1e-9)
        return { status: 'atingida', requiredAverage: 0, grade: null, freeWeight: free, ceiling };
    if (free <= 0)
        return {
            status: 'sem-disciplinas',
            requiredAverage: null,
            grade: null,
            freeWeight: 0,
            ceiling
        };
    const required = (target * (weight + free) - points) / free;
    if (required > MAX_IRA + 1e-9)
        return {
            status: 'impossivel',
            requiredAverage: required,
            grade: null,
            freeWeight: free,
            ceiling
        };
    return {
        status: 'possivel',
        requiredAverage: Math.max(0, required),
        grade: gradeFor(Math.max(0, required)),
        freeWeight: free,
        ceiling
    };
}

/** Quanto é preciso tirar daqui para frente para chegar ao IRA desejado. */
export function iraGoal(input: GoalInput): GoalResult {
    const free = input.currentWeight + futureWeight(input);
    const main = solve(input, free);
    const byGrade = GRADES.map((grade) => {
        const ira =
            input.weight + free > 0
                ? (input.points + gradeWeights[grade] * free) / (input.weight + free)
                : 0;
        return { grade, ira, reaches: ira >= input.target - 1e-9 };
    });
    const only =
        input.futureSemesters > 0 && input.currentWeight > 0
            ? solve(input, input.currentWeight)
            : null;
    return {
        ...main,
        byGrade,
        currentOnly: only && { status: only.status, grade: only.grade }
    };
}
