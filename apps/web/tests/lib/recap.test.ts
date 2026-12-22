import { describe, expect, test } from 'bun:test';

import { listSemesters } from '#/calendar';
import { buildRecap } from '#/lib/recap/build';
import {
    historyMonths,
    openingOf,
    recapWindow,
    shiftMonth,
    upcomingOpenings,
    type RecapRules
} from '#/lib/recap/window';

const TERMS = [
    { semester: '2025.4', start: '2026-01-05', end: '2026-02-14' },
    { semester: '2026.1', start: '2026-03-16', end: '2026-07-18' },
    { semester: '2026.2', start: '2026-08-10', end: '2026-12-14' },
    { semester: '2026.4', start: '2027-01-11', end: '2027-02-17' },
    { semester: '2027.1', start: '2027-03-15', end: '2027-07-16' },
    { semester: '2027.2', start: '2027-08-09', end: '2027-12-16' }
];

const RULES: RecapRules = {
    mode: 'monthly',
    days_before: 5,
    days_after: 5,
    month: 'auto',
    skip_months: []
};

const window = (day: string, rules: Partial<RecapRules> = {}) =>
    recapWindow({ ...RULES, ...rules }, day, TERMS);

describe('janela automática do recap', () => {
    test('abre nos últimos 5 dias do mês e vai até o dia 5 do seguinte, sobre o mês que acaba', () => {
        expect(window('2026-09-25').open).toBe(false);
        expect(window('2026-09-26')).toEqual({ open: true, month: '2026-09' });
        expect(window('2026-10-05')).toEqual({ open: true, month: '2026-09' });
        expect(window('2026-10-06').open).toBe(false);
    });

    test('respeita o tamanho de cada mês e a virada do ano', () => {
        expect(window('2026-10-26').open).toBe(false);
        expect(window('2026-10-27').month).toBe('2026-10');
        expect(window('2027-01-05')).toEqual({ open: true, month: '2026-12' });
        expect(window('2027-01-06').open).toBe(false);
    });

    test('férias e verão não abrem, a não ser que o painel inclua o verão', () => {
        expect(window('2027-01-28').open).toBe(false);
        expect(window('2027-01-28', { include_summer: true })).toEqual({
            open: true,
            month: '2027-01'
        });
    });

    test('o primeiro mês de aula já abre, mesmo com o semestre começando no meio dele', () => {
        expect(window('2027-03-28')).toEqual({ open: true, month: '2027-03' });
    });

    test('sem seguir o calendário, todo mês abre', () => {
        expect(window('2027-01-28', { follow_calendar: false }).open).toBe(true);
    });

    test('no último mês dá para abrir assim que as aulas acabam', () => {
        const rules = { semester_end: 'after_classes' as const };
        expect(window('2026-12-14', rules).open).toBe(false);
        expect(window('2026-12-15', rules)).toEqual({ open: true, month: '2026-12' });
        expect(window('2026-12-24', rules).open).toBe(true);
        expect(window('2026-12-28', rules).open).toBe(false);
    });

    test('no último mês dá para marcar a data; sem data marcada vale o fim do mês', () => {
        const rules = {
            semester_end: 'date' as const,
            semester_ends: [{ semester: '2026.2', opens: '2027-01-15', closes: '2027-01-20' }]
        };
        expect(window('2026-12-28', rules).open).toBe(false);
        expect(window('2027-01-17', rules)).toEqual({ open: true, month: '2026-12' });
        expect(window('2027-07-28', rules)).toEqual({ open: true, month: '2027-07' });
    });

    test('bloqueio e mês pulado fecham, e o mês fixo vale sempre', () => {
        const blocked = [{ starts: '2026-09-27', ends: '2026-09-30' }];
        expect(window('2026-09-26', { blocked }).open).toBe(true);
        expect(window('2026-09-28', { blocked }).open).toBe(false);
        expect(window('2026-09-28', { skip_months: [9] }).open).toBe(false);
        const fixed = window('2026-10-15', { mode: 'always', month: '2026-08' });
        expect(fixed).toEqual({ open: true, month: '2026-08' });
    });

    test('sempre aberto resume o mês mais recente com aulas', () => {
        expect(window('2027-02-10', { mode: 'always' })).toEqual({ open: true, month: '2026-12' });
    });

    test('datas marcadas: vale o período em curso, com o mês de cada um', () => {
        const rules = {
            mode: 'dates' as const,
            periods: [
                { opens: '2026-10-02', closes: '2026-10-09' },
                { opens: '2026-11-20', closes: '2026-11-30', month: '2026-08' }
            ]
        };
        expect(window('2026-10-09', rules)).toEqual({ open: true, month: '2026-09' });
        expect(window('2026-10-10', rules).open).toBe(false);
        expect(window('2026-11-25', rules)).toEqual({ open: true, month: '2026-08' });
    });

    test('todo mês com aula do calendário oficial abre uma vez, e nenhum mês de férias', () => {
        const terms = listSemesters().map(({ semester, classes }) => ({
            semester,
            start: classes.start,
            end: classes.end
        }));
        const last =
            terms
                .map((term) => term.end)
                .toSorted()
                .at(-1) ?? '';
        for (let month = '2026-03'; month <= last.slice(0, 7); month = shiftMonth(month, 1)) {
            const number = Number(month.slice(5));
            const opening = openingOf(RULES, month, terms);
            const teaching = number >= 3 && number <= 12;
            expect([month, opening !== null]).toEqual([month, teaching]);
            if (opening) {
                expect(recapWindow(RULES, opening.opens, terms)).toEqual({ open: true, month });
                expect(recapWindow(RULES, opening.closes, terms)).toEqual({ open: true, month });
            }
        }
    });

    test('a lista de próximas janelas vem em ordem e sem as férias', () => {
        const months = upcomingOpenings(RULES, '2026-12-20', TERMS, 4).map((item) => item.month);
        expect(months).toEqual(['2026-12', '2027-03', '2027-04', '2027-05']);
    });
});

describe('meses para rever', () => {
    test('pedido histórico indisponível não é substituído pelo mês da abertura atual', () => {
        expect(recapWindow(RULES, '2026-10-01', TERMS, '2026-02')).toEqual({
            open: false,
            month: '2026-02'
        });
        expect(recapWindow(RULES, '2026-10-01', TERMS, '2026-08')).toEqual({
            open: true,
            month: '2026-08'
        });
    });

    const history = (day: string, rules: Partial<RecapRules> = {}) =>
        historyMonths({ ...RULES, ...rules }, day, TERMS);

    test('traz os meses com aula dos últimos 12, do mais recente ao mais antigo', () => {
        expect(history('2026-12-21')).toEqual([
            '2026-11',
            '2026-10',
            '2026-09',
            '2026-08',
            '2026-07',
            '2026-06',
            '2026-05',
            '2026-04',
            '2026-03'
        ]);
        expect(history('2026-12-21', { include_summer: true })).toContain('2026-01');
    });

    test('o mês em curso só entra depois que o recap dele abre', () => {
        expect(history('2026-12-26')).not.toContain('2026-12');
        expect(history('2026-12-27')[0]).toBe('2026-12');
    });

    test('o painel limita, pula meses e desliga', () => {
        expect(history('2026-12-21', { history_months: 3 })).toEqual(['2026-11', '2026-10']);
        expect(history('2026-12-21', { skip_months: [11] })[0]).toBe('2026-10');
        expect(history('2026-12-21', { history: false })).toEqual([]);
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

    test('não conta chamadas futuras na presença do mês em andamento', () => {
        const recap = buildRecap({
            classrooms,
            lessons: [lesson('2026-09-01', 0), lesson('2026-09-25', 2)],
            month: '2026-09',
            today: '2026-09-24',
            minLessons: 1
        });
        expect(recap?.attendance).toEqual({ percentage: 100, presences: 2, absences: 0 });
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
