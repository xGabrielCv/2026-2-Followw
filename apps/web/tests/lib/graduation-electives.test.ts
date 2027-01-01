import { expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { planGraduation } from '#/lib/curriculum/graduation';
import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import {
    averagePace,
    failureImpact,
    fastestScenario,
    forecast,
    forecastText,
    lockGraduation,
    paceFor,
    pendingElectives,
    SCENARIOS,
    withElectives
} from '#/lib/graduation-plan';

const NORMAL = SCENARIOS[1].scenario;
const subject = (code: string, after?: string) => ({
    code,
    name: `Matéria ${code}`,
    hours: 60,
    prerequisites: after ? [[{ code: after }]] : []
});

// três obrigatórias em cadeia e uma livre: três semestres no mínimo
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
        { period: 1, subjects: [subject('A'), subject('D')] },
        { period: 2, subjects: [subject('B', 'A')] },
        { period: 3, subjects: [subject('C', 'B')] }
    ],
    complementary: []
});
const state = (optional?: number, done: string[] = []) =>
    withElectives(academicState([], null, new Set(done)), optional);

const workload = (pending: number): UserProfile['workload'] => ({
    total: 3000,
    pending_mandatory: 240,
    pending_optional: pending,
    pending_complementary: 0
});
const classroom = (code: string, kind: 'mandatory' | 'optional' | 'free', hours = 60) =>
    ({
        id: code,
        semester: '2026.2',
        current: true,
        grade: null,
        status: 'cursando',
        subject: { code, name: code, hours, kind }
    }) as unknown as Classroom;

test('optativas entram no espaço que sobra, sem empurrar as obrigatórias', () => {
    const plan = planGraduation(model, state(180), NORMAL);
    expect(plan.terms.map((term) => term.subjects.map(({ code }) => code))).toEqual([
        ['A', 'D'],
        ['B'],
        ['C']
    ]);
    expect(plan.terms.map((term) => term.optional)).toEqual([
        { subjects: 3, hours: 180 },
        { subjects: 0, hours: 0 },
        { subjects: 0, hours: 0 }
    ]);
    expect([plan.remainingHours, plan.optionalHours, plan.optionalLeft]).toEqual([240, 180, 0]);
});

test('com muitas optativas, a formatura vai além do fluxo obrigatório', () => {
    // 4 obrigatórias e 21 optativas, cinco por semestre
    const plan = planGraduation(model, state(1260), NORMAL);
    expect(plan.remainingSemesters).toBe(5);
    expect(forecastText(forecast(plan, '2026.2'))).toBe('2029.1');
    // só com as obrigatórias, a data sairia dois semestres antes
    expect(planGraduation(model, state(), NORMAL).remainingSemesters).toBe(3);
});

test('sem obrigatórias pendentes, ainda faltam os semestres das optativas', () => {
    const done = ['A', 'B', 'C', 'D'];
    const plan = planGraduation(model, state(400, done), NORMAL);
    // 400h: seis de 60h e uma de 40h
    expect(plan.terms.map((term) => term.optional)).toEqual([
        { subjects: 5, hours: 300 },
        { subjects: 2, hours: 100 }
    ]);
    expect(planGraduation(model, state(0, done), NORMAL).remainingSemesters).toBe(0);
});

test('as optativas respeitam o limite de horas do semestre', () => {
    const plan = planGraduation(model, state(240), { maxSubjects: 8, maxHours: 180, failures: [] });
    for (const { hours, optional } of plan.terms)
        expect(hours + optional.hours).toBeLessThanOrEqual(180);
    expect(plan.terms.map((term) => term.optional.hours)).toEqual([60, 120, 60]);
    // um teto menor do que uma matéria comum não pode travar o plano para sempre
    const small = planGraduation(model, state(60, ['A', 'B', 'C', 'D']), {
        maxSubjects: 5,
        maxHours: 30,
        failures: []
    });
    expect(small.terms.map((term) => term.optional.hours)).toEqual([30, 30]);
});

test('optativas que não cabem nos semestres simulados viram "ou depois"', () => {
    const plan = planGraduation(model, state(3000), {
        maxSubjects: 2,
        maxHours: null,
        failures: []
    });
    expect(plan.optionalLeft).toBeGreaterThan(0);
    expect(forecastText(forecast(plan, '2026.2'))).toEndWith('ou depois');
    expect(paceFor(model, state(3000), 20, { limit: 2 })).toBeNull();
});

test('meta, ritmo e reprovação contam as optativas', () => {
    // 4 obrigatórias + 8 optativas em 3 semestres: quatro por semestre
    expect(paceFor(model, state(480), 3)?.maxSubjects).toBe(4);
    expect(paceFor(model, state(), 3)?.maxSubjects).toBe(2);
    // com o teto do curso, a mesma meta deixa de caber
    expect(paceFor(model, state(480), 3, { maxHours: 180 })).toBeNull();
    expect(planGraduation(model, state(480), fastestScenario(180)).remainingSemesters).toBe(4);
    // 240h de obrigatórias e 480h de optativas a 120h por semestre
    expect(averagePace(model, state(480), 120, '2026.2').semesters).toBe(6);
    // refazer uma livre não atrasa com vaga sobrando, mas atrasa com a grade cheia
    expect(failureImpact(model, state(0), ['D'], '2026.2').extraSemesters).toBe(0);
    expect(failureImpact(model, state(660), ['D'], '2026.2').extraSemesters).toBe(1);
});

test('optativa em curso já não falta, e trancar faz voltar a faltar', () => {
    const user = { workload: workload(300), elective_max_workload: 60 };
    const history = [
        classroom('OPT1', 'optional'),
        // módulo livre só conta até o teto da matriz
        classroom('LIVRE1', 'free'),
        classroom('LIVRE2', 'free'),
        // a que está no fluxo escolhido conta como obrigatória, mesmo se o SIGAA disser optativa
        classroom('A', 'optional')
    ];
    expect(pendingElectives(user, history, model)).toBe(180);
    expect(pendingElectives(user, history, model, new Set(['OPT1']))).toBe(240);
    expect(pendingElectives({ ...user, workload: null }, history, model)).toBeUndefined();
    expect(pendingElectives({ ...user, workload: workload(60) }, history, model)).toBe(0);
});

test('trancar uma optativa pode atrasar a formatura', () => {
    // 4 obrigatórias e 11 optativas enchem três semestres de cinco
    const full = state(660);
    const locked = lockGraduation(model, full, ['OPT1'], '2026.2', NORMAL, 720);
    expect([locked.extraSemesters, locked.extraHours, locked.extraOptional]).toEqual([1, 0, 60]);
    expect(locked.outside).toEqual(['OPT1']);
    const free = lockGraduation(model, state(60), ['OPT1'], '2026.2', NORMAL, 120);
    expect([free.extraSemesters, free.extraOptional]).toEqual([0, 60]);
});
