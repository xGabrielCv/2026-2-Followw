import { expect, test } from 'bun:test';

import type { SemesterCalendar } from '#/calendar';

import { currentSemesterPhase, prioritizeByPhase } from '#/lib/semester-phase';

const semestre: SemesterCalendar = {
    semester: '2026.2',
    name: '2º semestre de 2026',
    period: { start: '2026-08-01', end: '2026-12-31' },
    classes: { start: '2026-08-10', end: '2026-12-10', instructional_days: 90 },
    events: [
        {
            name: 'Matrícula',
            start_date: '2026-07-20',
            end_date: '2026-07-25',
            category: 'enrollment'
        }
    ]
};

test('durante a matrícula a fase é de matrícula', () => {
    expect(currentSemesterPhase('2026-07-22', [semestre])?.id).toBe('matricula');
});

test('as fases seguem o avanço das aulas', () => {
    expect(currentSemesterPhase('2026-08-15', [semestre])?.id).toBe('inicio');
    expect(currentSemesterPhase('2026-10-01', [semestre])?.id).toBe('meio');
    expect(currentSemesterPhase('2026-12-01', [semestre])?.id).toBe('fim');
});

test('fora das aulas é recesso e sem calendário não há fase', () => {
    expect(currentSemesterPhase('2027-01-20', [semestre])?.id).toBe('recesso');
    expect(currentSemesterPhase('2026-10-01', [])).toBeUndefined();
});

test('a fase só sobe cartões que existem e mantém o resto na ordem', () => {
    const phase = currentSemesterPhase('2026-10-01', [semestre])!;
    const result = prioritizeByPhase(['a', 'unb_proic', 'b', 'unb_trancamento'], phase);
    expect(result).toEqual(['unb_trancamento', 'unb_proic', 'a', 'b']);
});

test('os dias entre as etapas da matrícula continuam sendo de matrícula', () => {
    const comEtapas: SemesterCalendar = {
        ...semestre,
        events: [
            {
                name: 'Etapa 1',
                start_date: '2026-07-27',
                end_date: '2026-07-29',
                category: 'enrollment'
            },
            {
                name: 'Etapa 2',
                start_date: '2026-08-03',
                end_date: '2026-08-04',
                category: 'enrollment'
            }
        ]
    };
    expect(currentSemesterPhase('2026-08-01', [comEtapas])?.id).toBe('matricula');
    expect(currentSemesterPhase('2026-08-05', [comEtapas])?.id).toBe('recesso');
});

test('período de verão não vira fase nem matrícula', () => {
    const verao: SemesterCalendar = {
        semester: '2026.4',
        name: 'Verão',
        period: { start: '2026-12-20', end: '2027-02-20' },
        classes: { start: '2027-01-11', end: '2027-02-17', instructional_days: 25 },
        events: [
            {
                name: 'Matrícula',
                start_date: '2026-12-22',
                end_date: '2026-12-28',
                category: 'enrollment'
            }
        ]
    };
    expect(currentSemesterPhase('2026-12-23', [semestre, verao])?.id).toBe('recesso');
    expect(currentSemesterPhase('2027-01-20', [semestre, verao])?.id).toBe('recesso');
});
