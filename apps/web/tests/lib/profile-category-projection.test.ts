import { describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { projectedCategoryHours } from '#/lib/profile';
function classroom(
    code: string,
    hours: number | null = 60,
    kind: Classroom['subject']['kind'] = null
): Classroom {
    return {
        id: code,
        number: '01',
        semester: '2026.2',
        current: true,
        status: 'cursando',
        subject: { code, name: code, hours, kind },
        professors: []
    };
}

describe('projectedCategoryHours', () => {
    test('soma as horas das disciplinas atuais por tipo na matriz', () => {
        expect(
            projectedCategoryHours([
                classroom('A', 60, 'mandatory'),
                classroom('B', 90, 'mandatory'),
                classroom('C', 30, 'optional')
            ])
        ).toEqual({ mandatory: 150, optional: 30 });
    });

    test('ignora módulo livre e disciplinas sem tipo conhecido', () => {
        expect(
            projectedCategoryHours([classroom('LIVRE', 60, 'free'), classroom('SEM', 60, null)])
        ).toEqual({ mandatory: 0, optional: 0 });
    });

    test('aplica os mesmos filtros da previsão de integralização', () => {
        expect(
            projectedCategoryHours([
                classroom('A', 60, 'mandatory'),
                { ...classroom('A', 60, 'mandatory'), id: 'outra' },
                { ...classroom('ANTIGA', 60, 'mandatory'), current: false },
                { ...classroom('TRANCADA', 60, 'optional'), status: 'trancado' },
                classroom('SEM_CARGA', null, 'optional')
            ])
        ).toEqual({ mandatory: 60, optional: 0 });
    });
});

function past(code: string, hours: number): Classroom {
    return { ...classroom(code, hours, 'free'), current: false, status: 'concluido', grade: 'MS' };
}

describe('módulo livre na previsão (correção do upstream #281)', () => {
    test('conta como optativa até o teto de eletivas, descontando as já aprovadas', () => {
        expect(projectedCategoryHours([classroom('LIVRE', 60, 'free')], 240)).toEqual({
            mandatory: 0,
            optional: 60
        });
        // 210 h de eletivas já aprovadas: sobram 30 h no teto de 240 h
        expect(
            projectedCategoryHours(
                [classroom('LIVRE', 60, 'free'), past('X1', 120), past('X2', 90)],
                240
            ).optional
        ).toBe(30);
    });

    test('sem o teto da matriz, o módulo livre continua de fora', () => {
        expect(projectedCategoryHours([classroom('LIVRE', 60, 'free')])).toEqual({
            mandatory: 0,
            optional: 0
        });
    });
});
