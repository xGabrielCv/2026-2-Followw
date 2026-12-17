import { describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { curriculumProgress, integralizationPercent, shownPercent } from '#/lib/integralization';
import { integralizationSubjects, simulateIntegralization } from '#/lib/integralization-simulation';
import { projectedCategoryHours, projectedIntegralization } from '#/lib/profile';

const item = (
    code: string,
    extra: Partial<Classroom> = {},
    kind: Classroom['subject']['kind'] = 'mandatory',
    hours = 60
): Classroom => ({
    id: code,
    number: '01',
    semester: '2026.2',
    current: true,
    status: 'cursando',
    subject: { code, name: code, hours, kind },
    professors: [],
    ...extra
});

// pelas horas são 67,24%; o SIGAA exibiria 67, e partir desse inteiro daria outra conta
const user = {
    integralization: 67,
    elective_max_workload: 360,
    workload: {
        total: 3480,
        pending_mandatory: 900,
        pending_optional: 240,
        pending_complementary: 0,
        mandatory: 2580,
        optional: 900,
        complementary: 0
    }
};
const closed = (grade: 'MI' | 'MM' | 'MS') =>
    ({ current: false, status: 'concluido', grade }) as const;
const semester = [
    item('A', closed('MM')),
    item('B', closed('MS')),
    item('C', closed('MI')),
    item('D'),
    item('E')
];

const approve = (codes: string[]) =>
    Object.fromEntries(
        codes.map((code) => [
            code,
            { outcome: 'approved' as const, category: 'mandatory' as const }
        ])
    );
const simulate = (codes: string[]) =>
    simulateIntegralization(
        user,
        integralizationSubjects(semester, '2026.2'),
        approve(codes),
        semester
    )!;

describe('integralização: turmas encerradas e em andamento', () => {
    test('a atual vem das horas, e o inteiro do SIGAA não entra na conta', () => {
        const result = simulate([]);
        expect(shownPercent(result.current)).toBe(67.24);
        expect(result.official).toBe(67);
    });

    test('perfil e simulador dão o mesmo resultado', () => {
        const profile = projectedIntegralization(
            user,
            projectedCategoryHours(semester, user.elective_max_workload)
        )!;
        const simulator = simulate(['D', 'E']);
        expect(simulator.added).toBe(120);
        expect(simulator.future).toBeCloseTo(profile, 10);
        expect(shownPercent(profile)).toBe(70.69);
    });

    test('turma encerrada, aprovada ou não, não é somada de novo', () => {
        expect(integralizationSubjects(semester, '2026.2').map((i) => i.subject.code)).toEqual([
            'D',
            'E'
        ]);
        expect(simulate(['A', 'B', 'C', 'D']).added).toBe(60);
    });

    test('atualização parcial das menções não muda as demais', () => {
        const partial = semester.map((c) => (c.subject.code === 'A' ? item('A') : c));
        expect(projectedCategoryHours(partial, 360).mandatory).toBe(180);
    });

    test('70% é alcançado com mais uma disciplina de 60 h', () => {
        const result = simulate(['D']);
        expect(result.future).toBeLessThan(70);
        expect(integralizationPercent({ total: 3480, completed: 2400 }, 60)).toBeGreaterThan(70);
    });
});

describe('integralização: regras gerais', () => {
    test('não arredonda para cima de um limite', () => {
        expect(shownPercent((2435 / 3480) * 100)).toBe(69.97);
        expect(shownPercent(69.996)).toBe(69.99);
        expect(shownPercent(70)).toBe(70);
        expect(shownPercent(68.96551)).toBe(68.97);
    });

    test('módulo livre segue o teto no simulador como no perfil', () => {
        const history = [
            item('ELE', { current: false, semester: '2025.1', grade: 'MS' }, 'free', 330),
            item('NOVA', {}, 'free', 60)
        ];
        const result = simulateIntegralization(
            user,
            integralizationSubjects(history, '2026.2'),
            { NOVA: { outcome: 'approved', category: 'free' } },
            history
        )!;
        expect(result.added).toBe(30);
        expect(projectedCategoryHours(history, 360).optional).toBe(30);
    });

    test('outra matriz: excedente de uma categoria não cobre outra', () => {
        const workload = {
            total: 2400,
            pending_mandatory: 30,
            pending_optional: 200,
            pending_complementary: 100
        };
        const progress = curriculumProgress(workload)!;
        expect(integralizationPercent(progress)).toBeCloseTo(86.25);
        const forecast = projectedCategoryHours([item('A', {}, 'mandatory', 90)]);
        expect(
            projectedIntegralization(
                { integralization: 86, workload: { ...user.workload, ...workload } },
                forecast
            )
        ).toBeCloseTo(87.5);
    });

    test('simula corretamente reprovação já contabilizada, duas MATR optativas e horas extras', () => {
        // Caso real sintético: 3480h totais, 870h obrig + 270h opt pendentes (= 2340h / 67,24% / SIGAA 67)
        const baseUser = {
            integralization: 67,
            elective_max_workload: 360,
            workload: {
                total: 3480,
                pending_mandatory: 870,
                pending_optional: 270,
                pending_complementary: 0,
                mandatory: 2580,
                optional: 900,
                complementary: 0
            }
        };
        const term = [
            item('OBR_APR', { current: false, status: 'concluido', grade: 'MM' }, 'mandatory', 60),
            item('OBR_REP', { current: false, status: 'concluido', grade: 'MI' }, 'mandatory', 60),
            item('OPT_1', { status: 'cursando' }, 'optional', 60),
            item('OPT_2', { status: 'cursando' }, 'optional', 60)
        ];
        const subjects = integralizationSubjects(term, '2026.2');
        expect(subjects.map((i) => i.subject.code)).toEqual(['OPT_1', 'OPT_2']);

        const res = simulateIntegralization(
            baseUser,
            subjects,
            {
                OPT_1: { outcome: 'approved', category: 'optional' },
                OPT_2: { outcome: 'approved', category: 'optional' }
            },
            term
        )!;
        expect(res.completedBefore).toBe(2340);
        expect(res.completedAfter).toBe(2460);
        expect(shownPercent(res.current)).toBe(67.24);
        expect(shownPercent(res.future)).toBe(70.69);
        expect(res.officialFuture).toBe(71);
        expect(res.pendingAfter).toEqual({
            mandatory: 870,
            optional: 150,
            complementary: 0,
            total: 1020
        });

        // Simular +60h extras de extensão como optativa leva optativas pendentes de 150h para 90h (72,41%)
        const withExtra = simulateIntegralization(
            baseUser,
            subjects,
            {
                OPT_1: { outcome: 'approved', category: 'optional' },
                OPT_2: { outcome: 'approved', category: 'optional' }
            },
            term,
            { optional: 60 }
        )!;
        expect(shownPercent(withExtra.future)).toBe(72.41);
        expect(withExtra.pendingAfter.optional).toBe(90);
    });
});
