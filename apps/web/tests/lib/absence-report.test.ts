import { expect, test } from 'bun:test';

import type { ClassroomFrequency, Lesson } from '#/queries/classrooms';

import {
    absenceReport,
    inconsistencies,
    maxAbsences,
    simulateExtra,
    stateOf,
    unbTable
} from '#/lib/absence-report';

const lesson = (date: string, status: Lesson['status'], absences = 0): Lesson => ({
    id: `${date}-${status}`,
    occurred_on: date,
    start_time: '10:00:00',
    end_time: '11:50:00',
    status,
    absences,
    marked: false
});

const data = (
    past: Lesson[],
    upcoming: Lesson[],
    totals: ClassroomFrequency['totals'],
    max: number | null
): ClassroomFrequency => ({
    progress: { taught: past.length, total: past.length + upcoming.length, percentage: 50 },
    frequency_status: 'registrada',
    lessons: past,
    upcoming,
    totals,
    max_absences: max
});

test('o limite é 25% da carga horária arredondado para baixo, como a tabela da UnB', () => {
    expect(maxAbsences(30)).toBe(7);
    expect(maxAbsences(60)).toBe(15);
    expect(maxAbsences(90)).toBe(22);
    expect(maxAbsences(null)).toBeNull();
});

test('com 30h, 8 horas de falta reprovam e 7 ainda não', () => {
    const rows = unbTable(30);
    expect(rows.find((row) => row.absences === 6)?.reproved).toBe(false);
    expect(rows.find((row) => row.absences === 8)).toEqual({
        absences: 8,
        percent: 26,
        reproved: true
    });
    expect(rows.at(-1)).toEqual({ absences: 30, percent: 100, reproved: true });
    expect(unbTable(60).find((row) => row.absences === 16)?.percent).toBe(26);
    expect(unbTable(90).find((row) => row.absences === 24)?.reproved).toBe(true);
});

test('relatório de uma turma de 60h com 10 horas de falta e 6 aulas pela frente', () => {
    const past = [lesson('2027-03-01', 'falta', 2)];
    const upcoming = [
        '2027-05-03',
        '2027-05-05',
        '2027-05-10',
        '2027-05-12',
        '2027-05-17',
        '2027-05-19'
    ].map((day) => lesson(day, 'nao_registrada'));
    const totals = {
        presences: 20,
        absences: 10,
        percentage: 66.7,
        max_absences: 15,
        estimated: false
    };
    const report = absenceReport(data(past, upcoming, totals, 15), 60);
    expect(report.limit).toBe(15);
    expect(report.left).toBe(5);
    expect(report.lessonLength).toBe(2);
    expect(report.skippableLessons).toBe(2);
    expect(report.upcomingHours).toBe(12);
    expect(report.mustAttendHours).toBe(7);
    expect(report.mustAttendLessons).toBe(4);
    expect(report.percentOfWorkload).toBe(16.7);
    expect(report.state).toBe('seguro');
    expect(report.worst.absences).toBe(22);
    expect(report.worst.state).toBe('reprovado');
    // 3 de maio de 2027 é segunda-feira: faltar a todas as segundas e quartas passa do limite
    const monday = report.weekdays.find((item) => item.weekday === 1);
    expect(monday?.lessons).toBe(3);
    expect(monday?.absences).toBe(16);
    expect(monday?.failsOn).toBe('2027-05-17');
});

test('estados: limite, atenção e reprovado por falta', () => {
    expect(stateOf(null, 2)).toBe('seguro');
    expect(stateOf(8, 2)).toBe('seguro');
    expect(stateOf(4, 2)).toBe('atencao');
    expect(stateOf(0, 2)).toBe('limite');
    expect(stateOf(-1, 2)).toBe('reprovado');
});

test('simulador de "e se eu faltar mais N aulas"', () => {
    const totals = {
        presences: 20,
        absences: 10,
        percentage: 66.7,
        max_absences: 15,
        estimated: false
    };
    const report = absenceReport(
        data([], [lesson('2027-05-03', 'nao_registrada')], totals, 15),
        60
    );
    expect(simulateExtra(report, 2)).toMatchObject({ absences: 14, left: 1, state: 'atencao' });
    expect(simulateExtra(report, 3)).toMatchObject({ absences: 16, left: -1, state: 'reprovado' });
});

test('aulas canceladas não entram nas contas e sem carga horária nada é inventado', () => {
    const upcoming = [lesson('2027-05-03', 'cancelada'), lesson('2027-05-05', 'nao_registrada')];
    const report = absenceReport(data([], upcoming, null, null), null);
    expect(report.upcomingLessons).toBe(1);
    expect(report.limit).toBeNull();
    expect(report.left).toBeNull();
    expect(report.skippableLessons).toBeNull();
    expect(report.state).toBe('seguro');
});

test('inconsistência: o que o aluno marcou contra o que o professor lançou', () => {
    const lessons = [
        lesson('2027-03-01', 'falta', 2),
        lesson('2027-03-03', 'presente', 0),
        lesson('2027-03-08', 'presente', 0),
        lesson('2027-03-10', 'nao_registrada')
    ];
    const totals = {
        presences: 2,
        absences: 2,
        percentage: 50,
        max_absences: 15,
        estimated: false
    };
    const frequency = data(lessons, [], totals, 15);
    const marks = {
        [lessons[0].id]: 'presente' as const,
        [lessons[1].id]: 'falta' as const,
        [lessons[2].id]: 'presente' as const,
        [lessons[3].id]: 'falta' as const
    };
    const found = inconsistencies(frequency, marks);
    expect(found.map((item) => [item.date, item.mine, item.sigaa])).toEqual([
        ['2027-03-01', 'presente', 'falta'],
        ['2027-03-03', 'falta', 'presente']
    ]);
    expect(inconsistencies(frequency, {})).toEqual([]);
});
