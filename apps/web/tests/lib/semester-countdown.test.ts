import { describe, expect, test } from 'bun:test';

import type { SemesterCalendar } from '#/calendar';

import { countdownText, upcomingClasses } from '#/lib/semester-countdown';

const semester = (name: string, start: string, end: string) =>
    ({ semester: name, classes: { start, end } }) as SemesterCalendar;
const semesters = [
    semester('2027.1', '2027-03-15', '2027-07-16'),
    semester('2026.2', '2026-08-10', '2026-12-14'),
    semester('2026.4', '2027-01-11', '2027-02-17')
];

describe('contagem até o início das aulas', () => {
    test('nas férias aponta o verão, mesmo fora de ordem no calendário', () => {
        const next = upcomingClasses('2026-12-23', semesters);
        expect(next).toMatchObject({ semester: '2026.4', summer: true, days: 19 });
        expect(countdownText(next!)).toBe('19 dias até o início das aulas de verão');
    });

    test('com aulas em andamento não há contagem, nem no primeiro e no último dia', () => {
        for (const date of ['2026-08-10', '2026-12-14', '2027-01-11', '2027-02-17'])
            expect(upcomingClasses(date, semesters)).toBeUndefined();
    });

    test('depois do verão conta até o semestre regular, no singular na véspera', () => {
        const next = upcomingClasses('2027-03-14', semesters);
        expect(next).toMatchObject({ semester: '2027.1', summer: false });
        expect(countdownText(next!)).toBe('1 dia até o início das aulas');
    });

    test('sem calendário à frente não inventa data', () => {
        expect(upcomingClasses('2028-01-01', semesters)).toBeUndefined();
    });
});
