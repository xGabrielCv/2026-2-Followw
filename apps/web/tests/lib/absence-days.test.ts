import { expect, test } from 'bun:test';

import { makeFormat } from '#/components/absences/AbsenceReportView';
import { maxAbsences, unbTable } from '#/lib/absence-report';

const days = makeFormat('dia', 2);
const hours = makeFormat('hora', 2);

test('o limite em dias de aula segue a tabela da UnB: 3, 7 e 11 dias (1 dia = 2 horas-aula)', () => {
    for (const [workload, expected] of [
        [30, 3],
        [60, 7],
        [90, 11]
    ] as const) {
        const limit = maxAbsences(workload) ?? 0;
        expect(days(limit, 'floor')).toBe(`${expected} dias`);
    }
});

test('o dia seguinte ao limite reprova: 4 dias em 30h, 8 em 60h e 12 em 90h', () => {
    for (const [workload, firstReproved] of [
        [30, 8],
        [60, 16],
        [90, 24]
    ] as const) {
        const rows = unbTable(workload);
        expect(rows.find((row) => row.reproved)?.absences).toBe(firstReproved);
        expect(rows.find((row) => row.absences === firstReproved - 2)?.reproved).toBe(false);
        expect(days(firstReproved)).toBe(`${firstReproved / 2} dias`);
    }
});

test('formata no singular, em horas-aula e com meio dia', () => {
    expect(days(2)).toBe('1 dia');
    expect(days(1)).toBe('0,5 dias');
    expect(hours(1)).toBe('1 hora-aula');
    expect(hours(22)).toBe('22 horas-aula');
    expect(makeFormat('dia', 4)(8)).toBe('2 dias');
});
