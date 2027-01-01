import { expect, test } from 'bun:test';

import type { AcademicState, FlowSubject } from '#/lib/curriculum/types';

import { planGraduation } from '#/lib/curriculum/graduation';
import { normalizeCurriculum } from '#/lib/curriculum/model';
import { flowStatistics } from '#/lib/curriculum/statistics';
import {
    availableNow,
    fastestScenario,
    planFor,
    progressOf,
    SCENARIOS
} from '#/lib/graduation-plan';

/**
 * O planejamento de formatura reaproveita os motores que o fluxo já usa (estatísticas e planejador).
 * Estes testes garantem que os números das duas telas batem para a mesma situação do aluno.
 */
const subject = (code: string, hours: number, prerequisites: string[][] = []) => ({
    code,
    name: `Matéria ${code}`,
    hours,
    prerequisites: prerequisites.map((group) => group.map((item) => ({ code: item })))
});

const model = normalizeCurriculum({
    sigaa_id: 1,
    code: 'X',
    active: true,
    valid_from: '2020.1',
    matrix: 'X',
    shift: null,
    course_id: 1,
    degree: 'B',
    modality: 'P',
    entry_semester: '2024.1',
    periods: [
        { period: 1, subjects: [subject('A', 60), subject('B', 60), subject('F', 30)] },
        {
            period: 2,
            subjects: [subject('C', 60, [['A']]), subject('D', 90, [['A', 'B']])]
        },
        { period: 3, subjects: [subject('E', 60, [['C'], ['D']]), subject('G', 60, [['E']])] }
    ],
    complementary: []
});

const states: Record<string, AcademicState> = {
    A: 'completed',
    B: 'completed',
    C: 'enrolled',
    D: 'overdue',
    E: 'pending',
    F: 'overdue',
    G: 'pending'
};
const state = (item: FlowSubject) => states[item.code] ?? 'unknown';

test('previsão: o plano do hub é o mesmo do planejador do fluxo', () => {
    for (const { scenario } of SCENARIOS) {
        expect(planFor(model, state, scenario)).toEqual(planGraduation(model, state, scenario));
    }
});

test('gargalos: os cinco primeiros do hub são os do planejador', () => {
    const planner = planGraduation(model, state, SCENARIOS[1].scenario).bottlenecks;
    const hub = planGraduation(model, state, {
        ...SCENARIOS[1].scenario,
        bottleneckLimit: 10
    }).bottlenecks;
    expect(hub.slice(0, 5)).toEqual(planner);
    expect(hub.length).toBeGreaterThanOrEqual(planner.length);
});

test('progresso: as horas concluídas batem com as estatísticas do fluxo', () => {
    const flow = flowStatistics(model, state);
    const progress = progressOf(model, state);
    expect(progress.hoursDone).toBe(flow.completed.hours);
    expect(progress.hoursTotal).toBe(flow.total.hours);
    expect(progress.inProgress).toBe(flow.enrolled.hours);
    expect(progress.percent).toBe(Math.floor((flow.completed.hours * 100) / flow.total.hours));
});

test('pode cursar agora: o mesmo conjunto das estatísticas do fluxo', () => {
    const flow = flowStatistics(model, state);
    expect(
        availableNow(model, state)
            .map((item) => item.code)
            .toSorted()
    ).toEqual(flow.available.map((item) => item.code).toSorted());
});

test('o que falta: as pendentes do plano são as não concluídas nem em curso do fluxo', () => {
    const flow = flowStatistics(model, state);
    const plan = planFor(model, state, SCENARIOS[1].scenario);
    expect(plan.remainingSubjects).toBe(
        flow.total.subjects - flow.completed.subjects - flow.enrolled.subjects
    );
    expect(plan.remainingHours).toBe(flow.total.hours - flow.completed.hours - flow.enrolled.hours);
});

test('trajetória mais curta: sem limite de matérias, bate com a cadeia mínima do fluxo', () => {
    const flow = flowStatistics(model, state);
    const fastest = planFor(model, state, fastestScenario(null));
    expect(fastest.remainingSemesters).toBe(flow.remainingSemesters);
    // nenhum ritmo do hub consegue ser mais curto do que o limite do fluxo
    for (const { scenario } of SCENARIOS) {
        expect(planFor(model, state, scenario).remainingSemesters).toBeGreaterThanOrEqual(
            flow.remainingSemesters
        );
    }
});

test('atrasadas: as do assistente são as marcadas como atrasadas no fluxo', () => {
    const flow = flowStatistics(model, state);
    const late = model.subjects.filter((item) => state(item) === 'overdue');
    expect(late.map((item) => item.code)).toEqual(flow.overdue.map((item) => item.code));
});
