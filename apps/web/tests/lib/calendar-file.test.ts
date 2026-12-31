import { describe, expect, test } from 'bun:test';

import type { CalendarEntry } from '#/queries/events';

import { buildCalendarFile, lastClassDay, remainingClasses } from '#/lib/calendar-file';

const classroom = (id: string, name: string, schedule: string, room: string | null = 'S1') => ({
    id,
    subject: { code: 'FGA0030', name },
    room,
    schedule,
    semester: '2026.2'
});
const entry = (fields: Partial<CalendarEntry>): CalendarEntry => ({
    id: 'e1',
    date: '2026-11-20',
    title: 'Prova 2',
    kind: 'prova',
    time: null,
    subject_code: null,
    notes: null,
    remind_days: null,
    ...fields
});
const now = new Date('2026-11-09T12:00:00Z');
const build = (extra: Partial<Parameters<typeof buildCalendarFile>[0]>) =>
    buildCalendarFile({ classrooms: [], entries: [], from: '2026-11-09', now, ...extra });
/** Desfaz a quebra de linha do formato, como faz quem importa. */
const lines = (file: string) => file.replaceAll('\r\n ', '').split('\r\n');

describe('arquivo para outra agenda', () => {
    test('cada aula é um evento em UTC, com sala, e feriado não entra', () => {
        const classrooms = [classroom('T1', 'ESTRUTURAS DE DADOS 2', '2M12')];
        const file = lines(build({ classrooms }));
        expect(file).toContain('DTSTART:20261109T110000Z');
        expect(file).toContain('DTEND:20261109T125000Z');
        expect(file).toContain('SUMMARY:Estruturas de Dados 2');
        expect(file).toContain('LOCATION:S1');
        expect(file).toContain('DTSTAMP:20261109T120000Z');

        // 12/10/2026 é feriado numa segunda
        const october = remainingClasses(classrooms, '2026-10-10').map(({ date }) => date);
        expect(october).not.toContain('2026-10-12');
        expect(october[0]).toBe('2026-10-19');
        expect(new Set(october).size).toBe(october.length);
        expect(october.at(-1)! <= lastClassDay(classrooms, '2026-10-10')!).toBe(true);
    });

    test('lançamento sem horário vale o dia inteiro; com lembrete, leva o aviso', () => {
        const file = lines(
            build({
                entries: [
                    entry({ remind_days: 3, subject_code: 'FGA0030' }),
                    entry({ id: 'e2', time: '14:00', date: '2026-12-01' }),
                    entry({ id: 'e3', date: '2026-11-01', title: 'Já passou' })
                ]
            })
        );
        expect(file).toContain('DTSTART;VALUE=DATE:20261120');
        expect(file).toContain('DTEND;VALUE=DATE:20261121');
        expect(file).toContain('SUMMARY:Prova 2 (FGA0030)');
        expect(file).toContain('TRIGGER:-P3D');
        expect(file).toContain('DTSTART:20261201T170000Z');
        expect(file.join()).not.toContain('Já passou');
        expect(file.filter((line) => line === 'BEGIN:VALARM')).toHaveLength(1);
    });

    test('escapa pontuação, dobra linha longa sem cortar acento e não leva observações', () => {
        const title = `Seminário; tema, parte 1\n${'ação '.repeat(30)}`.trim();
        const file = build({ entries: [entry({ title, notes: 'observação particular' })] });
        for (const line of file.split('\r\n'))
            expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
        expect(lines(file)).toContain(
            `SUMMARY:Seminário\\; tema\\, parte 1\\n${'ação '.repeat(30).trim()}`
        );
        expect(file).not.toContain('particular');
        expect(file.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
        expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    });

    test('os identificadores não se repetem e são os mesmos no próximo arquivo', () => {
        const classrooms = [
            classroom('T1', 'CÁLCULO 1', '246M12'),
            classroom('T2', 'FÍSICA 1', '35T23', null)
        ];
        const ids = (file: string) => lines(file).filter((line) => line.startsWith('UID:'));
        const first = ids(build({ classrooms, entries: [entry({})] }));
        expect(first.length).toBeGreaterThan(10);
        expect(new Set(first).size).toBe(first.length);
        const later = build({
            classrooms,
            entries: [entry({})],
            now: new Date('2026-11-09T18:00Z')
        });
        expect(ids(later)).toEqual(first);
    });

    test('sem semestre pela frente não há último dia de aula', () => {
        expect(lastClassDay([classroom('T1', 'X', '2M12')], '2030-01-01')).toBeNull();
        expect(remainingClasses([], '2026-11-09')).toEqual([]);
    });
});
