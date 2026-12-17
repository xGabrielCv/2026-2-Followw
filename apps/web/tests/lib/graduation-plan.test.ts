import { expect, test } from 'bun:test';

import type { CurriculumModel, FlowSubject } from '#/lib/curriculum/types';

import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import {
    availableNow,
    fastestScenario,
    forecast,
    failureImpact,
    lockGraduation,
    ownPace,
    recoveryPace,
    freeHoursPlan,
    missingChain,
    termOf,
    paceFor,
    progressOf,
    unlockedByEnrolled,
    planFor,
    requirements,
    SCENARIOS,
    subjectStatus
} from '#/lib/graduation-plan';

const subject = (code: string, _period: number, prerequisites: string[][] = []) => ({
    code,
    name: `Matéria ${code}`,
    hours: 60,
    prerequisites: prerequisites.map((group) => group.map((item) => ({ code: item })))
});

const model: CurriculumModel = normalizeCurriculum({
    sigaa_id: 1,
    code: 'X',
    valid_from: '2020.1',
    matrix: 'X',
    shift: null,
    course_id: 1,
    degree: 'B',
    modality: 'P',
    entry_semester: '2024.1',
    periods: [
        { period: 1, subjects: [subject('A', 1), subject('B', 1)] },
        { period: 2, subjects: [subject('C', 2, [['A']]), subject('D', 2, [['A', 'B']])] },
        { period: 3, subjects: [subject('E', 3, [['C'], ['D']])] }
    ],
    complementary: []
});

const stateOf = (done: string[]) => (item: FlowSubject) =>
    done.includes(item.code) ? ('completed' as const) : ('pending' as const);

test('previsão: semestres que faltam e o último semestre letivo', () => {
    const plan = planFor(model, stateOf([]), SCENARIOS[1].scenario);
    // A e B, depois C e D, depois E
    expect(plan.remainingSemesters).toBe(3);
    const result = forecast(plan, '2026.2');
    expect(result.lastSemester).toBe('2028.1');
    expect(result.subjects).toBe(5);
    expect(
        forecast(
            planFor(model, stateOf(['A', 'B', 'C', 'D', 'E']), SCENARIOS[1].scenario),
            '2026.2'
        ).lastSemester
    ).toBeNull();
});

test('o cenário mais rápido nunca demora mais que o normal', () => {
    const normal = planFor(model, stateOf([]), SCENARIOS[0].scenario).remainingSemesters;
    const fast = planFor(model, stateOf([]), fastestScenario(480)).remainingSemesters;
    expect(fast).toBeLessThanOrEqual(normal);
});

test('assistente: pré-requisitos faltando, grupos alternativos e o que a matéria libera', () => {
    const state = stateOf(['A']);
    const d = subjectStatus(model, state, 'D');
    expect(d?.canTake).toBe(false);
    expect(d?.prerequisites[0].codes.map((item) => [item.code, item.done])).toEqual([
        ['A', true],
        ['B', false]
    ]);
    expect(subjectStatus(model, state, 'C')?.canTake).toBe(true);
    // E aceita C ou D: nenhum feito ainda
    expect(subjectStatus(model, state, 'E')?.canTake).toBe(false);
    expect(subjectStatus(model, stateOf(['A', 'C']), 'E')?.canTake).toBe(true);
    expect(
        subjectStatus(model, state, 'A')
            ?.unlocks.map((item) => item.code)
            .toSorted()
    ).toEqual(['C', 'D']);
    expect(subjectStatus(model, state, 'Z')).toBeNull();
});

test('disponíveis agora: sem as feitas e só com pré-requisito cumprido', () => {
    expect(availableNow(model, stateOf(['A'])).map((item) => item.code)).toEqual(['B', 'C']);
});

test('requisitos de horas por grupo', () => {
    expect(requirements(null)).toEqual([]);
    const result = requirements({
        total: 3000,
        pending_mandatory: 300,
        pending_optional: 120,
        pending_complementary: 60,
        mandatory: 2000
    });
    expect(result.map((item) => item.pending)).toEqual([300, 120, 60]);
    expect(result[0].required).toBe(2000);
    expect(result[0].completed).toBe(1700);
    expect(result[1].required).toBeNull();
    expect(result[1].completed).toBeNull();
});

const state = (item: FlowSubject) =>
    item.code === 'A' || item.code === 'B'
        ? ('completed' as const)
        : item.code === 'C'
          ? ('enrolled' as const)
          : ('pending' as const);

test('trancar uma obrigatória em curso volta ela ao plano e pode atrasar a formatura', () => {
    // A concluída; C em curso (libera E); trancar C obriga a refazer C antes de E
    const efeito = lockGraduation(model, state, ['C', 'Z'], '2026.2');
    expect(efeito.inFlow.map((item) => item.code)).toEqual(['C']);
    expect(efeito.outside).toEqual(['Z']);
    expect(efeito.after.subjects).toBeGreaterThan(efeito.before.subjects);
    expect(efeito.extraHours).toBe(60);
    expect(efeito.extraSemesters).toBeGreaterThanOrEqual(0);
    const nada = lockGraduation(model, state, [], '2026.2');
    expect(nada.extraSemesters).toBe(0);
    expect(nada.extraHours).toBe(0);
});

test('ritmo para formar em N semestres: o menor número de matérias por semestre', () => {
    // cadeia A/B → C/D → E: no mínimo 3 semestres, com 2 matérias no primeiro
    expect(paceFor(model, stateOf([]), 3)?.maxSubjects).toBe(2);
    expect(paceFor(model, stateOf([]), 5)?.maxSubjects).toBe(1);
    // em 2 semestres não dá, por mais matérias que pegue
    expect(paceFor(model, stateOf([]), 2)).toBeNull();
});

test('reprovar numa matéria que destrava outras atrasa; numa isolada, não', () => {
    const atraso = failureImpact(model, stateOf([]), ['A'], '2026.2');
    expect(atraso.extraSemesters).toBeGreaterThan(0);
    expect(atraso.after.lastSemester).not.toBe(atraso.before.lastSemester);
    expect(failureImpact(model, stateOf([]), [], '2026.2').extraSemesters).toBe(0);
});

const oneRunning = (item: FlowSubject) =>
    item.code === 'A'
        ? ('enrolled' as const)
        : item.code === 'B'
          ? ('completed' as const)
          : ('pending' as const);

test('o que a matéria em curso libera ao ser aprovada', () => {
    const result = unlockedByEnrolled(model, oneRunning);
    expect(result.map((item) => item.subject.code)).toEqual(['A']);
    expect(result[0].opens.map((item) => item.code).toSorted()).toEqual(['C', 'D']);
});

test('progresso do fluxo em horas', () => {
    const result = progressOf(model, stateOf(['A', 'B']));
    expect(result).toEqual({ percent: 40, hoursDone: 120, hoursTotal: 300, inProgress: 0 });
});

test('cadeia que falta: só o que ainda não foi feito, na ordem de cursar', () => {
    expect(missingChain(model, stateOf([]), 'E').map((item) => item.code)).toEqual(['A', 'C', 'E']);
    expect(missingChain(model, stateOf(['A']), 'E').map((item) => item.code)).toEqual(['C', 'E']);
    expect(missingChain(model, stateOf(['A', 'C', 'E']), 'E')).toEqual([]);
    expect(missingChain(model, stateOf([]), 'Z')).toEqual([]);
});

test('em que semestre do plano a matéria entra', () => {
    const plan = planFor(model, stateOf([]), SCENARIOS[1].scenario);
    expect(termOf(plan, 'A')).toBe(1);
    expect(termOf(plan, 'E')).toBe(3);
    expect(termOf(plan, 'Z')).toBeNull();
});

test('compensar reprovação: pegar mais matérias por semestre evita o atraso', () => {
    // reprovar em A (que destrava C e D) com 5 por semestre ainda atrasa; o mínimo que compensa vem do plano
    const recovery = recoveryPace(model, stateOf([]), ['A'], '2026.2');
    expect(recovery.base.lastSemester).toBe('2028.1');
    const comReprovacao = planFor(model, stateOf([]), {
        maxSubjects: recovery.maxSubjects ?? 12,
        maxHours: null,
        failures: ['A']
    });
    const normal = planFor(model, stateOf([]), SCENARIOS[1].scenario);
    if (recovery.maxSubjects === null) {
        expect(comReprovacao.remainingSemesters).toBeGreaterThan(normal.remainingSemesters);
    } else {
        expect(comReprovacao.remainingSemesters).toBeLessThanOrEqual(normal.remainingSemesters);
    }
    // sem reprovar nada, o ritmo normal (5) já basta
    expect(recoveryPace(model, stateOf([]), [], '2026.2').maxSubjects).toBe(5);
});

test('ritmo próprio: média dos últimos semestres com aprovação', () => {
    expect(ownPace([])).toBeNull();
    expect(
        ownPace([
            { semester: '2023.1', hours: 600 },
            { semester: '2023.2', hours: 0 },
            { semester: '2024.1', hours: 300 },
            { semester: '2024.2', hours: 360 }
        ])
    ).toBe(420);
    expect(
        ownPace(
            [
                { semester: '2023.1', hours: 100 },
                { semester: '2023.2', hours: 200 }
            ],
            1
        )
    ).toBe(200);
});

test('horas livres: divide o que falta pelos semestres e converte em matérias de 60h', () => {
    const rows = freeHoursPlan(
        { total: 3000, pending_mandatory: 0, pending_optional: 240, pending_complementary: 100 },
        3
    );
    expect(rows.map((row) => [row.id, row.perSemester, row.subjectsPerSemester])).toEqual([
        ['optional', 80, 2],
        ['complementary', 34, 1]
    ]);
    expect(freeHoursPlan(null, 3)).toEqual([]);
    // sem semestres restantes, conta um só
    expect(
        freeHoursPlan(
            { total: 1, pending_mandatory: 0, pending_optional: 60, pending_complementary: 0 },
            0
        )[0].perSemester
    ).toBe(60);
});

test('pré-requisito feito fora do fluxo (optativa em curso) libera a matéria no plano', () => {
    const flow = normalizeCurriculum({
        sigaa_id: 2,
        code: 'ANTIGA',
        valid_from: '2017.1',
        matrix: 'X',
        shift: null,
        course_id: 1,
        degree: 'B',
        modality: 'P',
        entry_semester: '2022.1',
        periods: [{ period: 8, subjects: [subject('PRODUTO', 8, [['OPTATIVA']])] }],
        complementary: []
    });
    const history = [{ subject: { code: 'OPTATIVA' }, status: 'cursando' }];
    const state = academicState(history as never, null);
    const plan = planFor(flow, state, SCENARIOS[1].scenario);
    expect(plan.blocked).toEqual([]);
    expect(plan.remainingSemesters).toBe(1);
});
