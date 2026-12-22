import { describe, expect, test } from 'bun:test';

import { buildRecap } from '#/lib/recap/build';
import { recapWindow, type RecapRules } from '#/lib/recap/window';

const RULES: RecapRules = {
    mode: 'monthly',
    start_day: 25,
    duration_days: 10,
    month: 'auto',
    skip_months: []
};

describe('janela do recap', () => {
    test('abre no dia 25 e continua aberta no começo do mês seguinte, sobre o mesmo mês', () => {
        expect(recapWindow(RULES, '2026-09-24').open).toBe(false);
        expect(recapWindow(RULES, '2026-09-25')).toEqual({ open: true, month: '2026-09' });
        expect(recapWindow(RULES, '2026-10-04')).toEqual({ open: true, month: '2026-09' });
        expect(recapWindow(RULES, '2026-10-05').open).toBe(false);
    });

    test('abrindo no dia 1, resume o mês anterior, inclusive na virada do ano', () => {
        const rules = { ...RULES, start_day: 1, duration_days: 7 };
        expect(recapWindow(rules, '2027-01-03')).toEqual({ open: true, month: '2026-12' });
    });

    test('datas marcadas: vale o período em curso, com o mês de cada um', () => {
        const rules = {
            ...RULES,
            mode: 'dates' as const,
            periods: [
                { opens: '2026-10-02', closes: '2026-10-09' },
                { opens: '2026-11-20', closes: '2026-11-30', month: '2026-08' }
            ]
        };
        expect(recapWindow(rules, '2026-10-09')).toEqual({ open: true, month: '2026-09' });
        expect(recapWindow(rules, '2026-10-10').open).toBe(false);
        expect(recapWindow(rules, '2026-11-25')).toEqual({ open: true, month: '2026-08' });
    });

    test('mês pulado não abre e mês fixo vale sempre', () => {
        expect(recapWindow({ ...RULES, skip_months: [9] }, '2026-09-26').open).toBe(false);
        const fixed = { ...RULES, mode: 'always' as const, month: '2026-08' };
        expect(recapWindow(fixed, '2026-10-15')).toEqual({ open: true, month: '2026-08' });
    });
});

describe('resumo do mês', () => {
    const classrooms = [{ name: 'Cálculo', semester: '2026.2', schedule: '35M12' }];
    const lesson = (day: string, absences: number) => ({
        occurred_on: day,
        start_time: '08:00',
        end_time: '09:50',
        status: absences ? ('falta' as const) : ('presente' as const),
        absences,
        marked: false
    });

    test('conta as aulas previstas mesmo sem chamada lançada', () => {
        const recap = buildRecap({
            classrooms,
            lessons: [],
            month: '2026-09',
            today: '2026-09-30',
            minLessons: 2
        });
        expect(recap?.subjects).toEqual([{ name: 'Cálculo', hours: recap?.hours ?? 0 }]);
        expect(recap?.days).toBeGreaterThan(5);
        expect(recap?.shifts.night).toBe(0);
        expect(recap?.attendance).toBeNull();
    });

    test('a presença só entra com o mínimo de aulas do próprio mês', () => {
        const input = { classrooms, month: '2026-09', today: '2026-09-30', minLessons: 2 };
        const lessons = [lesson('2026-09-01', 0), lesson('2026-08-27', 2)];
        expect(buildRecap({ ...input, lessons })?.attendance).toBeNull();
        lessons.push(lesson('2026-09-03', 2));
        expect(buildRecap({ ...input, lessons })?.attendance?.percentage).toBe(50);
    });

    test('mês sem aula não gera recap', () => {
        expect(
            buildRecap({
                classrooms,
                lessons: [],
                month: '2026-01',
                today: '2026-01-31',
                minLessons: 2
            })
        ).toBeNull();
    });
});
