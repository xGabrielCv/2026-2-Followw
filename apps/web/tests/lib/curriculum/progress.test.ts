import { describe, expect, test } from 'bun:test';

import type { CourseCurriculum } from '#/queries/curriculum';

import {
    estimatedProgress,
    estimatedProgressBreakdown,
    matrixSubjectCategory
} from '#/lib/curriculum/progress';

const MATRIX: CourseCurriculum = {
    course_id: 1,
    sigaa_id: 10,
    code: 'M1',
    matrix: 'MATRIZ',
    active: true,
    valid_from: '2024.1',
    shift: 'D',
    degree: 'Bacharelado',
    modality: 'Presencial',
    entry_semester: '2026.1',
    total_workload: 300,
    required_workload: 180,
    optional_min_workload: 60,
    complementary_min_workload: 30,
    elective_max_workload: 60,
    periods: [
        {
            period: 0,
            subjects: [{ code: 'OPT0001', name: 'Optativa', hours: 60 }]
        },
        {
            period: 1,
            subjects: [
                {
                    code: 'OBR0001',
                    name: 'Obrigatória 1',
                    hours: 60,
                    equivalences: [[{ code: 'EQV0001', subject: null }]]
                },
                { code: 'OBR0002', name: 'Obrigatória 2', hours: 60 }
            ]
        }
    ],
    complementary: [{ code: 'CMP0001', name: 'Complementar', hours: 30 }]
};

describe('integralização estimada em outros cursos', () => {
    test('calcula horas obrigatórias, equivalentes, optativas, complementares e módulo livre', () => {
        const result = estimatedProgress(MATRIX, {
            EQV0001: { hours: 60 },
            OBR0002: { hours: 60 },
            OPT0001: { hours: 60 },
            CMP0001: { hours: 30 },
            LIV0001: { hours: 90 }
        });
        // obrigatórias: 120, optativas+livre (cap max(60, 300-180-30)=90): 60+min(60,90)=120 -> 90, comp: 30 => 240/300 = 80%
        expect(result).toEqual({ completed: 240, total: 300, percentage: 80 });
    });

    test('retorna null quando a matriz não informa carga horária completa', () => {
        expect(estimatedProgress({ ...MATRIX, total_workload: null }, {})).toBeNull();
    });

    test('tolera matriz antiga sem carga complementar ou teto de eletivas e classifica equivalências', () => {
        const legacy = {
            ...MATRIX,
            active: false,
            complementary_min_workload: null,
            elective_max_workload: null,
            complementary: []
        };
        const breakdown = estimatedProgressBreakdown(legacy, {
            EQV0001: { hours: 60 },
            OBR0002: { hours: 60 },
            OPT0001: { hours: 60 }
        })!;
        expect(breakdown.completed).toBe(180);
        expect(breakdown.pending.mandatory).toBe(60);
        expect(breakdown.pending.optional).toBe(60);
        expect(matrixSubjectCategory(legacy, 'eqv0001')).toBe('mandatory');
        expect(matrixSubjectCategory(legacy, 'LIV9999')).toBe('free');
    });

    test('reconhece equivalência específica do currículo no aproveitamento e classificação', () => {
        const withSpecific: CourseCurriculum = {
            ...MATRIX,
            periods: [
                {
                    period: 1,
                    subjects: [
                        {
                            code: 'OBR0001',
                            name: 'Obrigatória 1',
                            hours: 60,
                            specific_equivalences: [[{ code: 'ESP0001', subject: null }]]
                        }
                    ]
                }
            ]
        };
        const breakdown = estimatedProgressBreakdown(withSpecific, { ESP0001: { hours: 60 } })!;
        expect(breakdown.done.mandatory).toBe(60);
        expect(matrixSubjectCategory(withSpecific, 'esp0001')).toBe('mandatory');
    });

    test('prioriza matéria com menos alternativas ao consumir equivalências deduplicadas', () => {
        const prioritized: CourseCurriculum = {
            ...MATRIX,
            periods: [
                {
                    period: 1,
                    subjects: [
                        {
                            code: 'OBR0001',
                            name: 'Duas alternativas',
                            hours: 60,
                            equivalences: [
                                [{ code: 'ALT0001', subject: null }],
                                [{ code: 'ALT0002', subject: null }]
                            ],
                            specific_equivalences: [[{ code: 'ALT0001', subject: null }]]
                        },
                        {
                            code: 'OBR0002',
                            name: 'Uma alternativa',
                            hours: 60,
                            specific_equivalences: [[{ code: 'ALT0001', subject: null }]]
                        }
                    ]
                }
            ]
        };
        const breakdown = estimatedProgressBreakdown(prioritized, {
            ALT0001: { hours: 60 },
            ALT0002: { hours: 60 }
        })!;
        expect(breakdown.done.mandatory).toBe(120);
    });
});
