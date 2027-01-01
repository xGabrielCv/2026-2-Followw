import { expect, test } from 'bun:test';

import type { CurriculumModel, FlowSubject } from '#/lib/curriculum/types';

import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { flowStatistics } from '#/lib/curriculum/statistics';
import {
    availableNow,
    averagePace,
    fastestScenario,
    forecast,
    forecastText,
    failureImpact,
    lockGraduation,
    ownPace,
    recoveryPace,
    freeHoursPlan,
    missingChain,
    outsideRequirements,
    paceOptions,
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
    active: true,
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
        active: true,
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

type Extra = { corequisites?: string[][]; equivalences?: string[][]; hours?: number };
const flow = (...periods: [string, string[][]?, Extra?][][]) =>
    normalizeCurriculum({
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
        periods: periods.map((subjects, index) => ({
            period: index + 1,
            subjects: subjects.map(([code, prerequisites = [], extra = {}]) => ({
                ...subject(code, index + 1, prerequisites),
                hours: extra.hours ?? 60,
                corequisites: extra.corequisites?.map((group) => group.map((code) => ({ code }))),
                equivalences: extra.equivalences?.map((group) => group.map((code) => ({ code })))
            }))
        })),
        complementary: []
    });
const running = (code: string) =>
    academicState(
        [
            {
                id: code,
                semester: '2026.2',
                current: true,
                status: 'cursando',
                number: '01',
                subject: { code, name: code, hours: 60 },
                professors: []
            }
        ],
        null
    );

test('matéria fora do plano não vira "sem pendências"', () => {
    const presa = flow([['Q', [['FORA']]]]);
    const plan = planFor(presa, stateOf([]), SCENARIOS[1].scenario);
    expect(plan.remainingSemesters).toBe(0);
    expect(forecastText(forecast(plan, '2026.2'))).toBe('sem previsão');

    const parcial = flow([['A'], ['Q', [['FORA']]]]);
    const meio = forecast(planFor(parcial, stateOf([]), SCENARIOS[1].scenario), '2026.2');
    expect(forecastText(meio)).toBe('2027.1 ou depois');
    expect(meio.blocked.map((item) => item.code)).toEqual(['Q']);

    const feito = forecast(planFor(parcial, stateOf(['A', 'Q']), SCENARIOS[1].scenario), '2026.2');
    expect(forecastText(feito)).toBe('sem pendências');
});

test('a média de horas não é um teto: matéria grande cabe e o ritmo lento demora mais', () => {
    const curso = flow([['A'], ['B'], ['TCC', [], { hours: 300 }]]);
    // 420 h a 45 h por semestre: 10 semestres, e não zero
    expect(averagePace(curso, stateOf([]), 45, '2026.2').semesters).toBe(10);
    expect(averagePace(curso, stateOf([]), 120, '2026.2').semesters).toBe(4);
    // nem com o dobro do ritmo termina antes do que os pré-requisitos deixam
    expect(averagePace(model, stateOf([]), 6000, '2026.2').semesters).toBe(3);
    expect(averagePace(curso, stateOf(['A', 'B', 'TCC']), 120, '2026.2').lastSemester).toBeNull();
});

test('pré-requisito antigo, fora da matriz, não esconde o caminho que falta', () => {
    const direito = flow([['A']], [['B', [['A'], ['ANTIGA']]]], [['Z', [['ANTIGA']]]]);
    const codes = (code: string) =>
        missingChain(direito, stateOf([]), code).map((item) => item.code);
    expect(codes('B')).toEqual(['A', 'B']);
    // as estatísticas do fluxo e o plano contam a mesma cadeia
    const semZ = flow([['A']], [['B', [['A'], ['ANTIGA']]]]);
    expect(flowStatistics(semZ, stateOf([])).remainingSemesters).toBe(2);
    expect(planFor(semZ, stateOf([]), fastestScenario(null)).remainingSemesters).toBe(2);
    // sem outro caminho, diz o que falta de fora em vez de "já pode cursar"
    const status = subjectStatus(direito, stateOf([]), 'Z');
    expect(codes('Z')).toEqual(['Z']);
    expect(status?.canTake).toBe(false);
    expect(
        status && outsideRequirements(direito, stateOf([]), status).map((item) => item.code)
    ).toEqual(['ANTIGA']);
    const livre = subjectStatus(direito, stateOf([]), 'B');
    expect(livre && outsideRequirements(direito, stateOf([]), livre)).toEqual([]);
});

test('reprovar na matéria em curso custa um semestre, o mesmo que trancar', () => {
    const cadeia = flow([['A']], [['B', [['A']]]]);
    const state = running('A');
    expect(failureImpact(cadeia, state, ['A'], '2026.2').extraSemesters).toBe(1);
    expect(lockGraduation(cadeia, state, ['A'], '2026.2').extraSemesters).toBe(1);
});

test('turma equivalente: trancar ou reprovar nela atrasa a obrigatória que ela cobre', () => {
    const cadeia = flow([['A', [], { equivalences: [['A2']] }]], [['B', [['A']]]]);
    const state = running('A2');
    const trancada = lockGraduation(cadeia, state, ['A2', 'OPT'], '2026.2');
    expect(trancada.inFlow.map((item) => item.code)).toEqual(['A']);
    expect(trancada.outside).toEqual(['OPT']);
    expect(trancada.extraSemesters).toBe(1);
    expect(trancada.extraHours).toBe(60);
    expect(failureImpact(cadeia, state, ['A'], '2026.2').extraSemesters).toBe(1);
});

test('correquisitos entram juntos: uma matéria por semestre não dá conta do par', () => {
    const par = flow([
        ['T', [], { corequisites: [['P']] }],
        ['P', [], { corequisites: [['T']] }]
    ]);
    expect(paceFor(par, stateOf([]), 1)?.maxSubjects).toBe(2);
    // a matéria presa por dado de fora não impede a meta das outras
    const comPresa = flow([['A'], ['Q', [['FORA']]]]);
    expect(paceFor(comPresa, stateOf([]), 1)?.maxSubjects).toBe(1);
});

test('os ritmos a comparar não repetem uma linha, e o ritmo atual fica sempre', () => {
    const hours = (average: number) => paceOptions(average).map((option) => option.hours);
    // média de 60h: "uma matéria a menos" cairia nas mesmas 30h da metade, e "+1 matéria" no dobro
    expect(hours(60)).toEqual([30, 60, 120]);
    expect(hours(300)).toEqual([150, 240, 300, 360, 600]);
    for (const average of [15, 30, 45, 60, 90, 120, 300]) {
        const options = paceOptions(average);
        expect(new Set(options.map((option) => option.hours)).size).toBe(options.length);
        expect(options.filter((option) => option.hours === average)).toEqual([
            { label: 'Seu ritmo atual', hours: average }
        ]);
    }
});
