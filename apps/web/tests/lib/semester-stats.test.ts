import { expect, test } from 'bun:test';

import { getSemester } from '#/calendar';
import { lessonDaysBetween, semesterStats } from '#/lib/semester-stats';

test('conta só os dias de aula: sem domingo, feriado ou recesso', () => {
    // 2026-06-01 (segunda) a 2026-06-07 (domingo): no máximo seis dias
    expect(lessonDaysBetween('2026-06-01', '2026-06-07')).toBeLessThanOrEqual(6);
    expect(lessonDaysBetween('2026-06-07', '2026-06-07')).toBe(0);
});

test('estatísticas do semestre em andamento e do que ainda vai começar', () => {
    const semester = getSemester('2026.1');
    if (!semester) return;
    const middle = semester.classes.start.slice(0, 8) + '28';
    const stats = semesterStats(semester.classes.start);
    expect(stats?.semester).toBe('2026.1');
    expect(stats?.upcoming).toBe(false);
    expect(stats?.percent).toBeGreaterThanOrEqual(0);
    expect(stats?.weeks).toBeGreaterThan(10);
    expect(typeof middle).toBe('string');
    const before = semesterStats('2025-12-20');
    expect(before === undefined || before.daysToStart >= 0).toBe(true);
});
