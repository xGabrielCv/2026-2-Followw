import { expect, test } from 'bun:test';

import type { SemesterCalendar } from '#/calendar';

import { periodFromKey } from '#/lib/wrapped/period';
import { dateAtProgress, semesterProgress, wrappedIsOpen } from '#/lib/wrapped/window';

const semestre = (semester: string, start: string, end: string): SemesterCalendar => ({
    semester,
    name: semester,
    period: { start, end },
    classes: { start, end, instructional_days: 80 },
    events: []
});
const calendario = [
    semestre('2026.1', '2026-03-16', '2026-07-18'),
    semestre('2026.2', '2026-08-10', '2026-12-14'),
    semestre('2026.4', '2027-01-11', '2027-02-17'),
    semestre('2027.1', '2027-03-15', '2027-07-16')
];
const periodo = periodFromKey('2026')!;
const aberto = (opens: string, closes: string, today: string) =>
    wrappedIsOpen({ opens, closes, period: periodo, semesters: calendario, today });

test('automático não restringe nada', () => {
    expect(aberto('auto', 'auto', '2026-01-10')).toBe(true);
    expect(aberto('auto', 'auto', '2030-01-10')).toBe(true);
});

test('abre quando o último semestre do período chega ao percentual', () => {
    expect(semesterProgress(calendario[1], '2026-08-09')).toBe(0);
    expect(semesterProgress(calendario[1], '2026-12-14')).toBe(1);
    expect(aberto('98%', 'auto', '2026-10-01')).toBe(false);
    expect(aberto('98%', 'auto', '2026-12-13')).toBe(true);
    expect(aberto('98%', 'auto', '2026-12-30')).toBe(true);
});

test('fecha quando o semestre seguinte chega ao percentual; verão não conta', () => {
    expect(aberto('98%', '10%', '2027-02-01')).toBe(true);
    expect(aberto('98%', '10%', '2027-03-15')).toBe(true);
    expect(aberto('98%', '10%', '2027-04-10')).toBe(false);
});

test('datas abrem e fecham nos dias exatos, e se combinam com percentual', () => {
    expect(aberto('2026-12-20', 'auto', '2026-12-19')).toBe(false);
    expect(aberto('2026-12-20', 'auto', '2026-12-20')).toBe(true);
    expect(aberto('auto', '2027-03-25', '2027-03-25')).toBe(true);
    expect(aberto('auto', '2027-03-25', '2027-03-26')).toBe(false);
    expect(aberto('98%', '2027-03-25', '2027-03-26')).toBe(false);
});

test('sem o calendário do semestre citado, o percentual não impede', () => {
    const sem = (opens: string, closes: string) =>
        wrappedIsOpen({ opens, closes, period: periodo, semesters: [], today: '2026-01-01' });
    expect(sem('98%', '10%')).toBe(true);
});

test('percentual de um semestre escolhido, inclusive o de férias', () => {
    // 2026.4 (férias) escolhido de propósito: 50% de 38 dias
    expect(aberto('50%@2026.4', 'auto', '2027-01-20')).toBe(false);
    expect(aberto('50%@2026.4', 'auto', '2027-01-30')).toBe(true);
    // fecha aos 10% do 2027.1, escolhido por nome
    expect(aberto('auto', '10%@2027.1', '2027-03-20')).toBe(true);
    expect(aberto('auto', '10%@2027.1', '2027-04-05')).toBe(false);
    // semestre citado que não existe no calendário: não impede nada
    expect(aberto('98%@2099.1', '10%@2099.2', '2026-01-01')).toBe(true);
});

test('a data calculada de um percentual é o primeiro dia em que ele é atingido', () => {
    for (const semester of calendario) {
        for (const fraction of [0.1, 0.5, 0.98, 1]) {
            const date = dateAtProgress(semester, fraction);
            expect(semesterProgress(semester, date)).toBeGreaterThanOrEqual(fraction);
            const before = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000)
                .toISOString()
                .slice(0, 10);
            if (date > semester.classes.start)
                expect(semesterProgress(semester, before)).toBeLessThan(fraction);
        }
    }
});
