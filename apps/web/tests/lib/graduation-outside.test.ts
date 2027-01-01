import { expect, test } from 'bun:test';

import type { FlowSubject } from '#/lib/curriculum/types';

import { planGraduation } from '#/lib/curriculum/graduation';
import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { flowStatistics } from '#/lib/curriculum/statistics';
import {
    availableNow,
    fastestScenario,
    missingChain,
    outsideRequirements,
    planFor,
    subjectStatus,
    unlockedByEnrolled
} from '#/lib/graduation-plan';

/**
 * A matriz costuma citar como requisito um código que saiu do fluxo. Quando o cadastro diz quem vale
 * por ele, cursar quem vale libera a matéria: a mesma regra das recomendações no servidor.
 */
const refs = (...groups: string[][]) => groups.map((group) => group.map((code) => ({ code })));

interface Extra {
    hours?: number;
    prerequisites?: ReturnType<typeof refs>;
    corequisites?: ReturnType<typeof refs>;
    equivalences?: ReturnType<typeof refs>;
    specific_equivalences?: ReturnType<typeof refs>;
}

const subject = (code: string, extra: Extra = {}) => ({
    code,
    name: `Matéria ${code}`,
    hours: 60,
    ...extra
});

const course = (
    periods: ReturnType<typeof subject>[][],
    outside?: Record<string, string[][]>,
    optional: ReturnType<typeof subject>[] = []
) =>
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
        periods: [
            { period: 0, subjects: optional },
            ...periods.map((subjects, index) => ({ period: index + 1, subjects }))
        ],
        complementary: [],
        outside_equivalences: outside
    });

const having =
    (done: string[], enrolled: string[] = []) =>
    (item: FlowSubject) =>
        done.includes(item.code)
            ? ('completed' as const)
            : enrolled.includes(item.code)
              ? ('enrolled' as const)
              : ('pending' as const);
const codes = (items: readonly { code: string }[]) => items.map((item) => item.code);
const fast = fastestScenario(null);

// B exige o código antigo, e o cadastro do antigo diz que a matéria A (do fluxo) vale por ele
const replaced = course([[subject('A')], [subject('B', { prerequisites: refs(['ANTIGA']) })]], {
    ANTIGA: [['A']]
});

test('código antigo citado como requisito: quem vale por ele libera a matéria', () => {
    const plan = planFor(replaced, having([]), fast);
    expect(plan.blocked).toEqual([]);
    expect(plan.terms.map((term) => codes(term.subjects))).toEqual([['A'], ['B']]);
    expect(codes(missingChain(replaced, having([]), 'B'))).toEqual(['A', 'B']);
    expect(flowStatistics(replaced, having([])).remainingSemesters).toBe(2);
    expect(codes(replaced.unlocks.get('A') ?? [])).toEqual(['B']);

    const before = subjectStatus(replaced, having([]), 'B');
    expect(before?.canTake).toBe(false);
    expect(before && outsideRequirements(replaced, having([]), before)).toEqual([]);

    const after = subjectStatus(replaced, having(['A']), 'B');
    expect(after?.canTake).toBe(true);
    expect(codes(availableNow(replaced, having(['A'])))).toEqual(['B']);
    const [running] = unlockedByEnrolled(replaced, having([], ['A']));
    expect(codes(running.opens)).toEqual(['B']);
});

test('sem cadastro que diga quem vale, a matéria continua fora do plano com o motivo', () => {
    const catalogs: (Record<string, string[][]> | undefined)[] = [
        undefined,
        {},
        { ANTIGA: [[]] },
        { ANTIGA: [['OUTRA']] }
    ];
    for (const outside of catalogs) {
        const model = course(
            [[subject('A')], [subject('B', { prerequisites: refs(['ANTIGA']) })]],
            outside
        );
        const plan = planFor(model, having(['A']), fast);
        expect(plan.blocked).toMatchObject([
            { code: 'B', reason: 'pré-requisito não confirmado no histórico nem neste plano' }
        ]);
        expect(subjectStatus(model, having(['A']), 'B')?.canTake).toBe(false);
    }
});

test('o conjunto só vale inteiro, e equivalente de equivalente não conta', () => {
    const pair = course(
        [[subject('A'), subject('C')], [subject('B', { prerequisites: refs(['ANTIGA']) })]],
        { ANTIGA: [['A', 'C']] }
    );
    expect(subjectStatus(pair, having(['A']), 'B')?.canTake).toBe(false);
    expect(subjectStatus(pair, having(['A', 'C']), 'B')?.canTake).toBe(true);
    expect(codes(missingChain(pair, having([]), 'B'))).toEqual(['A', 'C', 'B']);

    const chained = course(
        [
            [subject('A')],
            [subject('B', { prerequisites: refs(['ANTIGA']) })],
            [subject('D', { prerequisites: refs(['MEIO']) })]
        ],
        { ANTIGA: [['MEIO']], MEIO: [['A']] }
    );
    expect(subjectStatus(chained, having(['A']), 'D')?.canTake).toBe(true);
    expect(subjectStatus(chained, having(['A']), 'B')?.canTake).toBe(false);
});

test('optativa da matriz citada como requisito usa as equivalências dela', () => {
    const model = course(
        [[subject('A')], [subject('B', { prerequisites: refs(['OPT']) })]],
        undefined,
        [subject('OPT', { specific_equivalences: refs(['A']) })]
    );
    expect(planFor(model, having([]), fast).blocked).toEqual([]);
});

test('entre duas opções de fora, as contas usam a mais curta', () => {
    const model = course(
        [
            [subject('A'), subject('C')],
            [subject('D', { prerequisites: refs(['C']) })],
            [subject('B', { prerequisites: refs(['ANTIGA']) })]
        ],
        { ANTIGA: [['D'], ['A']] }
    );
    expect(codes(missingChain(model, having([]), 'B'))).toEqual(['A', 'B']);
    expect(flowStatistics(model, having([])).remainingSemesters).toBe(2);
    expect(planFor(model, having([]), fast).remainingSemesters).toBe(2);
});

test('correquisito de fora: entra junto com quem vale por ele, ou diz que não foi confirmado', () => {
    const together = course([[subject('T', { corequisites: refs(['ANTIGA']) }), subject('P')]], {
        ANTIGA: [['P']]
    });
    const plan = planFor(together, having([]), fast);
    expect(plan.terms.map((term) => codes(term.subjects).toSorted())).toEqual([['P', 'T']]);

    // a U depende da T, que nunca entra: o motivo não pode ser falta de espaço
    const alone = course([
        [
            subject('T', { corequisites: refs(['ANTIGA']) }),
            subject('U', { corequisites: refs(['T']) })
        ]
    ]);
    const reason = 'correquisito não confirmado no histórico nem neste plano';
    expect(planFor(alone, having([]), fast).blocked).toMatchObject([
        { code: 'T', reason },
        { code: 'U', reason }
    ]);
});

test('equivalência que só vale na matriz também tira a matéria do plano', () => {
    const model = course([
        [subject('A')],
        [subject('B', { specific_equivalences: refs(['A']) })],
        [subject('C', { prerequisites: refs(['B']) })]
    ]);
    const plan = planFor(model, having(['A']), fast);
    expect(plan.terms.map((term) => codes(term.subjects))).toEqual([['C']]);
});

test('equivalente de equivalente não cumpre a obrigatória, no plano como no fluxo', () => {
    // em Ciência da Computação, a FGA0142 vale pela CIC0099, e a CIC0099 vale pela CIC0003
    const model = course([
        [
            subject('CIC0099', { equivalences: refs(['FGA0142']) }),
            subject('CIC0003', { equivalences: refs(['CIC0099']) })
        ]
    ]);
    const passed = (code: string) => academicState([], null, new Set([code]));
    const plan = planFor(model, passed('FGA0142'), fast);
    expect(plan.terms.map((term) => codes(term.subjects))).toEqual([['CIC0003']]);
    expect(flowStatistics(model, passed('FGA0142')).completed.subjects).toBe(1);
    // quem cursa a própria CIC0099 cumpre as duas
    expect(planFor(model, passed('CIC0099'), fast).remainingSemesters).toBe(0);
});

test('teto de horas apertado: o plano sai no menor número de semestres', () => {
    // só cabem 120 h por semestre: 90+30 duas vezes. Quem começa pelas pequenas gasta três
    const model = course([
        [
            subject('A', { hours: 30 }),
            subject('B', { hours: 30 }),
            subject('C', { hours: 90 }),
            subject('D', { hours: 90 })
        ]
    ]);
    const plan = planGraduation(model, having([]), { maxSubjects: 3, maxHours: 120, failures: [] });
    expect(plan.remainingSemesters).toBe(2);
    expect(plan.terms.map((term) => term.hours)).toEqual([120, 120]);
});
