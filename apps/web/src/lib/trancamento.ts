import type { Classroom } from '#/queries/classrooms';

import {
    simulateIndexes,
    simulationKey,
    type Grade,
    type SimulatedGrades
} from '#/lib/academic-simulation';

export interface Indexes {
    ira: number | null;
    mp: number | null;
}

export interface GradeOutcome extends Indexes {
    grade: Grade;
    /** trancar deixa o índice mais alto do que cursar e tirar essa menção? */
    lockBetterIra: boolean;
    lockBetterMp: boolean;
}

export interface LockImpact {
    /** como estão hoje, sem as matérias escolhidas valendo nada */
    today: Indexes;
    /** índices se as matérias escolhidas forem trancadas */
    locked: Indexes;
    /** índices se as escolhidas forem cursadas até o fim com cada menção */
    byGrade: GradeOutcome[];
    /** a maior menção com a qual trancar ainda deixa o IRA mais alto; `null` se nunca compensa */
    iraBreakEven: Grade | null;
}

const GRADES: Grade[] = ['SS', 'MS', 'MM', 'MI', 'II', 'SR'];

const EPSILON = 1e-9;

/**
 * Efeito de trancar matérias do semestre atual no IRA e na MP. Trancada, a matéria sai do cálculo
 * dos dois; cursada, entra com a menção final. Tudo calculado no aparelho.
 */
export function lockImpact(
    groups: [string, Classroom[]][],
    entry: string | null,
    current: string | undefined,
    curriculum: Set<string> | null,
    lockedKeys: ReadonlySet<string>,
    overrides: SimulatedGrades = {}
): LockImpact {
    const without = groups.map(
        ([semester, items]) =>
            [
                semester,
                semester === current
                    ? items.filter((item) => !lockedKeys.has(simulationKey(item)))
                    : items
            ] as [string, Classroom[]]
    );
    const index = (list: [string, Classroom[]][], grades: SimulatedGrades): Indexes => {
        const { ira, mp } = simulateIndexes(list, entry, current, curriculum, grades);
        return { ira, mp };
    };
    const locked = index(without, overrides);
    const today = index(groups, overrides);
    const byGrade = GRADES.map((grade): GradeOutcome => {
        const assumed: SimulatedGrades = { ...overrides };
        for (const key of lockedKeys) assumed[key] = grade;
        const kept = index(groups, assumed);
        return {
            grade,
            ira: kept.ira,
            mp: kept.mp,
            lockBetterIra:
                locked.ira !== null && (kept.ira === null || locked.ira > kept.ira + EPSILON),
            lockBetterMp: locked.mp !== null && (kept.mp === null || locked.mp > kept.mp + EPSILON)
        };
    });
    const iraBreakEven = byGrade.find((outcome) => outcome.lockBetterIra)?.grade ?? null;
    return { today, locked, byGrade, iraBreakEven };
}

export interface Range {
    min: number;
    max: number;
}

export interface Scenarios {
    /** IRA se passar (SS, MS ou MM) */
    pass: Range | null;
    /** IRA se reprovar (MI, II ou SR) */
    fail: Range | null;
    /** a maior menção com a qual trancar ainda deixa o IRA mais alto (inclui "passar com pouco") */
    verdict:
        | 'sempre-tranca'
        | 'tranca-se-reprovar'
        | 'tranca-se-pouco'
        /** só as piores reprovações deixam o índice abaixo de trancar */
        | 'tranca-se-reprovar-feio'
        | 'nunca';
}

const PASS: Grade[] = ['SS', 'MS', 'MM'];

function span(values: number[]): Range | null {
    if (values.length === 0) return null;
    return { min: Math.min(...values), max: Math.max(...values) };
}

/** Resume a tabela por menção em dois cenários simples: passar ou reprovar. */
export function scenarios(impact: LockImpact, index: 'ira' | 'mp' = 'ira'): Scenarios {
    const better = index === 'ira' ? 'lockBetterIra' : 'lockBetterMp';
    const pick = (passing: boolean) =>
        impact.byGrade
            .filter((item) => PASS.includes(item.grade) === passing)
            .flatMap((item) => (item[index] === null ? [] : [item[index]]));
    const count = (passing: boolean) =>
        impact.byGrade.filter((item) => PASS.includes(item.grade) === passing && item[better])
            .length;
    const failBetter = count(false);
    const passBetter = count(true);
    const failTotal = impact.byGrade.length - PASS.length;
    return {
        pass: span(pick(true)),
        fail: span(pick(false)),
        verdict:
            failBetter === failTotal && passBetter === PASS.length
                ? 'sempre-tranca'
                : failBetter === failTotal && passBetter > 0
                  ? 'tranca-se-pouco'
                  : failBetter === failTotal
                    ? 'tranca-se-reprovar'
                    : failBetter > 0
                      ? 'tranca-se-reprovar-feio'
                      : 'nunca'
    };
}
