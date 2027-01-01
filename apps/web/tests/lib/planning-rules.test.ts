import { describe, expect, test } from 'bun:test';

import type { FlowSubject } from '#/lib/curriculum/types';
import type { PlannedClass } from '#/lib/planned-schedule';
import type { Classroom } from '#/queries/classrooms';

import { getNoClassReason, listSemesters } from '#/calendar';
import { absenceReport, simulateExtra, unbTable } from '#/lib/absence-report';
import { type Grade, simulateIndexes, type SimulatedGrades } from '#/lib/academic-simulation';
import { buildCalendarFile } from '#/lib/calendar-file';
import { mentionFor, scoreSummary } from '#/lib/classroom-scores';
import { MAX_TERMS, planGraduation } from '#/lib/curriculum/graduation';
import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { flowStatistics } from '#/lib/curriculum/statistics';
import { withElectives } from '#/lib/graduation-plan';
import { simulateIntegralization } from '#/lib/integralization-simulation';
import { iraGoal } from '#/lib/ira-goal';
import { DEFAULT_PREFERENCES, type Shift, suggestSchedules } from '#/lib/schedule-optimizer';
import { lockImpact } from '#/lib/trancamento';

/**
 * Cada conta do Planejamento refeita aqui por outro caminho, direto da regra escrita, e comparada com
 * a do app em milhares de casos sorteados. A semente é fixa: o mesmo teste dá sempre o mesmo resultado.
 */
let seed = 20261;
const random = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
};
const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
const some = <T>(items: readonly T[], chance: number) => items.filter(() => random() < chance);
const times = (count: number, run: (index: number) => void) => {
    for (let index = 0; index < count; index++) run(index);
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// Resolução CEG 0001/2020: o peso da menção, as horas e o semestre do curso, que para no sexto
const POINTS: Record<Grade, number> = { SS: 5, MS: 4, MM: 3, MI: 2, II: 1, SR: 0 };
const GRADES = Object.keys(POINTS) as Grade[];
const HOURS = [30, 60, 90, 120];

describe('IRA, MP, meta e trancamento', () => {
    interface Taken {
        code: string;
        term: number;
        hours: number;
        grade: Grade | null;
    }
    const semesterOf = (term: number) =>
        `${2022 + Math.floor((term - 1) / 2)}.${((term - 1) % 2) + 1}`;
    const classroom = ({ code, term, hours, grade }: Taken): Classroom =>
        ({
            id: `${code}-${term}`,
            subject: { code, name: code, hours },
            semester: semesterOf(term),
            status: grade === null ? 'cursando' : 'concluido',
            grade,
            current: grade === null,
            number: '01',
            professors: []
        }) as Classroom;
    const student = () => {
        const terms = between(1, 9);
        const taken: Taken[] = [];
        for (let term = 1; term <= terms; term++)
            times(between(1, 6), (index) =>
                taken.push({
                    code: `M${term}${index}`,
                    term,
                    hours: pick(HOURS),
                    grade: term === terms ? null : pick(GRADES)
                })
            );
        const groups = Array.from({ length: terms }, (_, index) => terms - index).map(
            (term): [string, Classroom[]] => [
                semesterOf(term),
                taken.filter((item) => item.term === term).map(classroom)
            ]
        );
        return { taken, terms, groups, current: semesterOf(terms) };
    };
    const ira = (taken: Taken[]) => {
        const graded = taken.filter((item) => item.grade !== null);
        const weight = sum(graded.map(({ hours, term }) => hours * Math.min(term, 6)));
        if (weight === 0) return null;
        return (
            sum(
                graded.map(({ hours, term, grade }) => POINTS[grade!] * hours * Math.min(term, 6))
            ) / weight
        );
    };
    const mp = (taken: Taken[], curriculum: Set<string>) => {
        const graded = taken.filter((item) => item.grade !== null && curriculum.has(item.code));
        const weight = sum(graded.map(({ hours }) => hours));
        return weight === 0
            ? null
            : sum(graded.map(({ hours, grade }) => POINTS[grade!] * hours)) / weight;
    };
    const same = (found: number | null, expected: number | null) => {
        if (expected === null || found === null) expect(found).toBe(expected);
        else expect(found).toBeCloseTo(expected, 9);
    };

    test('IRA e MP saem iguais à fórmula, com e sem menção simulada', () => {
        times(1500, () => {
            const { taken, groups, current } = student();
            const curriculum = new Set(some(taken, 0.7).map(({ code }) => code));
            const overrides: SimulatedGrades = {};
            const simulated = taken.map((item) => {
                if (random() > 0.3) return item;
                const grade = pick([...GRADES, null]);
                overrides[`${semesterOf(item.term)}:${item.code}`] = grade;
                return { ...item, grade };
            });
            const found = simulateIndexes(groups, '2022.1', current, curriculum, overrides);
            same(found.ira, ira(simulated));
            same(found.mp, mp(simulated, curriculum));
        });
    });

    test('a menção pedida pela meta alcança o IRA, e a logo abaixo dela não', () => {
        times(3000, () => {
            const input = {
                target: between(10, 50) / 10,
                points: 0,
                weight: between(0, 40) * 30,
                currentWeight: between(0, 12) * 30 * 3,
                futureSemesters: between(0, 4),
                futureHours: between(4, 14) * 30,
                period: between(1, 9)
            };
            input.points = input.weight * random() * 5;
            const result = iraGoal(input);
            const free =
                input.currentWeight +
                sum(
                    Array.from(
                        { length: input.futureSemesters },
                        (_, index) => input.futureHours * Math.min(input.period + index + 1, 6)
                    )
                );
            const after = (points: number) =>
                (input.points + points * free) / (input.weight + free);
            if (result.status === 'sem-disciplinas') return expect(free).toBe(0);
            if (result.status === 'atingida')
                return expect(input.points / input.weight).toBeGreaterThanOrEqual(
                    input.target - 1e-6
                );
            if (result.status === 'impossivel') return expect(after(5)).toBeLessThan(input.target);
            expect(after(result.requiredAverage!)).toBeCloseTo(Math.max(input.target, after(0)), 6);
            const points = POINTS[result.grade!];
            expect(after(points)).toBeGreaterThanOrEqual(input.target - 1e-6);
            if (points > 0) expect(after(points - 1)).toBeLessThan(input.target);
        });
    });

    test('trancar equivale a nunca ter pegado a matéria', () => {
        times(600, () => {
            const { taken, terms, groups, current } = student();
            const curriculum = new Set(some(taken, 0.7).map(({ code }) => code));
            const locked = some(
                taken.filter(({ term }) => term === terms),
                0.5
            );
            const impact = lockImpact(
                groups,
                '2022.1',
                current,
                curriculum,
                new Set(locked.map(({ code }) => `${current}:${code}`))
            );
            same(impact.locked.ira, ira(taken.filter((item) => !locked.includes(item))));
            for (const outcome of impact.byGrade) {
                const kept = taken.map((item) =>
                    locked.includes(item) ? { ...item, grade: outcome.grade } : item
                );
                same(outcome.ira, ira(kept));
                same(outcome.mp, mp(kept, curriculum));
                const before = impact.locked.ira;
                if (before !== null && outcome.ira !== null)
                    expect(outcome.lockBetterIra).toBe(before > outcome.ira + 1e-9);
            }
        });
    });
});

test('calculadora de notas: a nota pedida alcança a menção, e um centésimo a menos não', () => {
    // Regimento Geral, art. 122
    const mention = (average: number) =>
        average >= 9
            ? 'SS'
            : average >= 7
              ? 'MS'
              : average >= 5
                ? 'MM'
                : average >= 3
                  ? 'MI'
                  : average > 0
                    ? 'II'
                    : 'SR';
    times(3000, () => {
        const items = Array.from({ length: between(1, 6) }, (_, index) => ({
            id: String(index),
            name: '',
            weight: between(1, 40) / pick([1, 4, 10]),
            score: random() < 0.6 ? between(0, 100) / 10 : null
        }));
        const total = sum(items.map(({ weight }) => weight));
        const final = (score: number) =>
            sum(items.map((item) => item.weight * (item.score ?? score))) / total;
        const { needs, complete } = scoreSummary(items);
        expect(complete).toBe(items.every(({ score }) => score !== null));
        if (complete) {
            expect(mentionFor(final(0))).toBe(mention(Math.round(final(0) * 1e9) / 1e9));
            return;
        }
        const floor = { SS: 9, MS: 7, MM: 5 } as Record<string, number>;
        expect(needs.map((need) => need.mention)).toEqual(['SS', 'MS', 'MM']);
        for (const need of needs) {
            const from = floor[need.mention];
            if (need.status === 'garantida') expect(final(0)).toBeGreaterThanOrEqual(from - 1e-6);
            else if (need.status === 'impossivel') expect(final(10)).toBeLessThan(from);
            else if (need.status === 'precisa') {
                expect(final(need.score)).toBeGreaterThanOrEqual(from - 1e-6);
                expect(final(need.score - 0.0101)).toBeLessThan(from);
            }
        }
    });
});

test('faltas: reprova a partir da primeira hora acima de 25% da carga horária', () => {
    times(1500, () => {
        const workload = pick([15, 30, 45, 60, 75, 90, 120]);
        const used = between(0, Math.floor(workload / 2));
        const lesson = (day: number) => ({
            id: String(day),
            occurred_on: new Date(Date.UTC(2026, 9, day)).toISOString().slice(0, 10),
            start_time: '08:00',
            end_time: '09:50',
            status: 'nao_lancada'
        });
        const report = absenceReport(
            {
                lessons: [],
                upcoming: Array.from({ length: between(0, 20) }, (_, index) => lesson(index + 1)),
                totals: { absences: used, percentage: null },
                max_absences: null
            } as never,
            workload
        );
        const fails = (absences: number) => absences * 4 > workload;
        expect(report.state === 'reprovado').toBe(fails(used));
        expect(report.worst.state === 'reprovado').toBe(fails(used + report.upcomingHours));
        const safe = report.skippableLessons!;
        if (!fails(used)) {
            expect(fails(used + safe * 2)).toBe(false);
            if (safe < report.upcomingLessons) expect(fails(used + (safe + 1) * 2)).toBe(true);
            // assistindo ao mínimo pedido e faltando ao resto, não reprova
            expect(fails(used + report.upcomingHours - report.mustAttendHours!)).toBe(false);
        }
        const extra = between(0, 6);
        expect(simulateExtra(report, extra).state === 'reprovado').toBe(fails(used + extra * 2));
        for (const day of report.weekdays) expect(day.failsOn !== null).toBe(fails(day.absences));
        for (const row of unbTable(workload)) expect(row.reproved).toBe(fails(row.absences));
    });
});

test('integralização: cada categoria abate só o que falta nela, e o módulo livre respeita o teto', () => {
    times(2000, () => {
        const pending = {
            mandatory: between(0, 20) * 30,
            optional: between(0, 12) * 30,
            complementary: between(0, 8) * 15
        };
        const left = pending.mandatory + pending.optional + pending.complementary;
        const total = left + between(1, 60) * 30;
        const room = pick([null, 0, 60, 120, 360]);
        const items = Array.from({ length: between(0, 7) }, (_, index) => ({
            code: `M${index}`,
            hours: pick(HOURS),
            category: pick(['mandatory', 'optional', 'complementary', 'free'] as const),
            outcome: pick(['approved', 'failed', 'withdrawn', 'pending'] as const)
        }));
        const result = simulateIntegralization(
            {
                workload: {
                    total,
                    pending_mandatory: pending.mandatory,
                    pending_optional: pending.optional,
                    pending_complementary: pending.complementary
                },
                integralization: 0
            } as never,
            items.map(({ code, hours }) => ({ subject: { code, name: code, hours } })) as never,
            Object.fromEntries(
                items.map(({ code, outcome, category }) => [code, { outcome, category }])
            ),
            [],
            {},
            room
        )!;
        const gained = (category: string) =>
            sum(
                items
                    .filter((item) => item.outcome === 'approved' && item.category === category)
                    .map(({ hours }) => hours)
            );
        const free = room === null ? 0 : Math.min(gained('free'), room);
        const after =
            Math.max(0, pending.mandatory - gained('mandatory')) +
            Math.max(0, pending.optional - gained('optional') - free) +
            Math.max(0, pending.complementary - gained('complementary'));
        expect(result.pendingAfter.total).toBe(after);
        expect(result.completedAfter + result.pendingAfter.total).toBe(total);
        expect(result.future).toBeCloseTo(((total - after) / total) * 100, 9);
    });
});

// A tabela de horários da UnB: começo e fim de cada tempo
const SLOTS: Record<string, [string, string]> = {
    M1: ['08:00', '08:55'],
    M2: ['08:55', '09:50'],
    M3: ['10:00', '10:55'],
    M4: ['10:55', '11:50'],
    M5: ['12:00', '12:55'],
    T1: ['12:55', '13:50'],
    T2: ['14:00', '14:55'],
    T3: ['14:55', '15:50'],
    T4: ['16:00', '16:55'],
    T5: ['16:55', '17:50'],
    T6: ['18:00', '18:55'],
    N1: ['19:00', '19:50'],
    N2: ['19:50', '20:40'],
    N3: ['20:50', '21:40'],
    N4: ['21:40', '22:30']
};
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Os tempos de um código, um a um: "35T23" -> terça e quinta, T2 e T3. */
const cells = (schedule: string) =>
    schedule.split(' ').flatMap((part) => {
        const [, days, shift, slots] = /^(\d+)([MTN])(\d+)$/.exec(part)!;
        return days
            .split('')
            .flatMap((day) =>
                slots.split('').map((slot) => ({ day: Number(day) - 1, slot: `${shift}${slot}` }))
            );
    });
const randomSchedule = () => {
    const shift = pick(['M', 'T', 'N']);
    const first = between(1, 3);
    return `${pick(['2', '3', '4', '5', '6', '24', '35', '46', '7'])}${shift}${first}${random() < 0.8 ? first + 1 : ''}`;
};

test('grade sugerida: a busca encontra a melhor de todas as combinações possíveis', () => {
    const shiftOf = (time: string): Shift =>
        minutes(time) < 720 ? 'morning' : minutes(time) < 1080 ? 'afternoon' : 'night';
    times(250, () => {
        const subjects = Array.from({ length: between(2, 5) }, (_, index) => ({
            code: `M${index}`,
            name: `M${index}`,
            required: random() < 0.4,
            options: Array.from({ length: between(1, 4) }, (_, number) => ({
                code: `M${index}`,
                name: `M${index}`,
                number: `0${number}`,
                hours: pick([30, 60, 90]),
                schedule: randomSchedule()
            })) as unknown as PlannedClass[]
        }));
        const weight = () => between(0, 3) as 0 | 1 | 2 | 3;
        const prefs = {
            ...DEFAULT_PREFERENCES,
            blockedWeekdays: some([1, 2, 3, 4, 5, 6], 0.1),
            avoidShifts: some(['morning', 'afternoon', 'night'] as const, 0.3),
            maxHours: pick([null, 120, 180, 240]),
            weights: {
                fewerDays: weight(),
                fewerGaps: weight(),
                avoidShifts: weight(),
                balance: weight(),
                progress: weight()
            },
            priority: some(
                subjects.map(({ code }) => code),
                0.2
            )
        };
        // força bruta: todas as escolhas, uma a uma, direto da regra
        const value = (items: PlannedClass[]): number | null => {
            const used = items.flatMap((item) =>
                cells(item.schedule!).map((cell) => ({ ...cell, item }))
            );
            if (used.some(({ day }) => prefs.blockedWeekdays.includes(day))) return null;
            if (new Set(used.map(({ day, slot }) => `${day}${slot}`)).size < used.length)
                return null;
            if (prefs.maxHours !== null && sum(items.map(({ hours }) => hours!)) > prefs.maxHours)
                return null;
            const days = [...new Set(used.map(({ day }) => day))].map((day) => {
                // aulas seguidas da mesma turma contam do começo ao fim do bloco
                const blocks = items
                    .flatMap((item) => {
                        const mine = used
                            .filter((cell) => cell.item === item && cell.day === day)
                            .map(({ slot }) => SLOTS[slot]);
                        return mine.length ? [[minutes(mine[0][0]), minutes(mine.at(-1)![1])]] : [];
                    })
                    .toSorted((a, b) => a[0] - b[0]);
                let gaps = 0;
                blocks.slice(1).forEach(([start], index) => {
                    const gap = start - blocks[index][1];
                    if (gap >= 15) gaps += gap;
                });
                return { gaps, total: sum(blocks.map(([start, end]) => end - start)) };
            });
            const mean = sum(days.map(({ total }) => total)) / (days.length || 1);
            const spread = Math.sqrt(
                sum(days.map(({ total }) => (total - mean) ** 2)) / (days.length || 1)
            );
            const avoided = sum(
                items.flatMap((item) =>
                    [...new Set(cells(item.schedule!).map(({ day }) => day))].map((day) => {
                        const mine = cells(item.schedule!)
                            .filter((cell) => cell.day === day)
                            .map(({ slot }) => SLOTS[slot]);
                        return prefs.avoidShifts.includes(shiftOf(mine[0][0]))
                            ? minutes(mine.at(-1)![1]) - minutes(mine[0][0])
                            : 0;
                    })
                )
            );
            const optional = items.filter((item) =>
                subjects.some(({ code, required }) => code === item.code && !required)
            ).length;
            const w = prefs.weights;
            return (
                (w.progress * 1000 + 500) * optional +
                w.progress *
                    600 *
                    items.filter(({ code }) => prefs.priority.includes(code)).length -
                w.fewerDays * 120 * days.length -
                (w.fewerGaps * sum(days.map(({ gaps }) => gaps))) / 2 -
                (w.avoidShifts * avoided) / 3 -
                w.balance * spread
            );
        };
        let combos: PlannedClass[][] = [[]];
        for (const { required, options } of subjects)
            combos = combos.flatMap((chosen) => [
                ...options.map((option) => [...chosen, option]),
                ...(required ? [] : [chosen])
            ]);
        const values = combos
            .filter((items) => items.length > 0)
            .flatMap((items) => value(items) ?? []);
        const { suggestions, truncated } = suggestSchedules(subjects, prefs, 3, 1_000_000, 60_000);
        expect(truncated).toBe(false);
        if (values.length === 0) return expect(suggestions).toEqual([]);
        for (const { items, score } of suggestions) expect(value(items)).toBeCloseTo(score, 6);
        expect(suggestions[0].score).toBeCloseTo(Math.max(...values), 6);
    });
});

test('arquivo de agenda: lido de volta, tem cada aula no dia e na hora da tabela da UnB', () => {
    const { classes } = listSemesters().find(({ semester }) => semester === '2026.2')!;
    times(60, (round) => {
        const schedule = randomSchedule();
        const from = new Date(Date.parse(classes.start) + between(0, 90) * 86_400_000)
            .toISOString()
            .slice(0, 10);
        const file = buildCalendarFile({
            classrooms: [
                {
                    id: `T${round}`,
                    subject: { code: 'FGA0030', name: 'TURMA' },
                    schedule,
                    semester: '2026.2'
                }
            ],
            entries: [],
            from,
            now: new Date('2026-08-01T12:00:00Z')
        });
        // o que um calendário entende do arquivo, no fuso de Brasília
        const local = (value: string) => {
            const [, year, month, day, hour, minute] = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)00Z$/.exec(
                value
            )!;
            return new Date(Date.UTC(+year, +month - 1, +day, +hour - 3, +minute))
                .toISOString()
                .slice(0, 16);
        };
        const found = [...file.matchAll(/DTSTART:(\S+)\r\nDTEND:(\S+)/g)].map(
            ([, start, end]) => `${local(start)} ${local(end).slice(11)}`
        );
        const expected: string[] = [];
        for (let time = Date.parse(from); time <= Date.parse(classes.end); time += 86_400_000) {
            const date = new Date(time).toISOString().slice(0, 10);
            const today = cells(schedule).filter(({ day }) => day === new Date(time).getUTCDay());
            if (today.length === 0 || getNoClassReason(date)) continue;
            expected.push(`${date}T${SLOTS[today[0].slot][0]} ${SLOTS[today.at(-1)!.slot][1]}`);
        }
        expect(found).toEqual(expected);
    });
});

test('plano de formatura: nenhum semestre fura requisito, limite ou conta de horas', () => {
    times(700, () => {
        // curso sorteado: requisitos sempre de períodos anteriores, alguns por código antigo
        const codes: string[] = [];
        const outside: Record<string, string[][]> = {};
        const periods = Array.from({ length: between(2, 6) }, (_, index) => {
            const before = [...codes];
            const subjects = Array.from({ length: between(1, 5) }, () => {
                const code = `M${codes.length}`;
                codes.push(code);
                const group = () =>
                    some(before, 0.25).map((required) => {
                        if (random() > 0.2) return { code: required };
                        outside[`X${required}`] = [[required]];
                        return { code: `X${required}` };
                    });
                return {
                    code,
                    name: code,
                    hours: pick(HOURS),
                    prerequisites: before.length
                        ? [group(), group()].filter((items) => items.length)
                        : []
                };
            });
            return { period: index + 1, subjects };
        });
        const model = normalizeCurriculum({
            sigaa_id: 1,
            code: 'X',
            active: true,
            valid_from: '2020.1',
            matrix: 'X',
            shift: null,
            course_id: 1,
            degree: 'B',
            modality: 'P',
            entry_semester: '2024.1',
            periods,
            complementary: [],
            outside_equivalences: outside
        });
        const done = new Set(some(codes, random() * 0.6));
        const electives = pick([0, 0, 60, 90, 240, 615]);
        const state = withElectives(academicState([], 2, done), electives);
        const maxSubjects = between(1, 6);
        const maxHours = pick([null, 120, 240, 360]);
        const failures = some(codes, 0.05);
        const plan = planGraduation(model, state, { maxSubjects, maxHours, failures });
        const passed = new Set(done);
        const counts = (code: string) =>
            passed.has(code) || (code.startsWith('X') && passed.has(code.slice(1)));
        const met = ({ prerequisites }: FlowSubject) =>
            !prerequisites?.length ||
            prerequisites.some((group) => group.every(({ code }) => counts(code)));
        let left = electives;
        for (const { subjects, failed, hours, optional } of plan.terms) {
            const all = [...subjects, ...failed];
            expect(all.length + optional.subjects).toBeLessThanOrEqual(maxSubjects);
            if (maxHours !== null) expect(hours + optional.hours).toBeLessThanOrEqual(maxHours);
            left -= optional.hours;
            // nenhuma optativa espera se ainda havia vaga e horas para ela
            const room = (maxHours ?? Infinity) - hours - optional.hours;
            if (left > 0 && all.length + optional.subjects < maxSubjects)
                expect(room).toBeLessThan(Math.min(60, left));
            expect(hours).toBe(sum(all.map((item) => item.hours ?? 0)));
            for (const item of all) {
                expect(passed.has(item.code)).toBe(false);
                expect(met(item)).toBe(true);
            }
            for (const { code } of subjects) passed.add(code);
        }
        expect(plan.optionalLeft).toBe(left);
        // tudo entra, cada matéria uma vez, e nenhum plano é mais curto do que a cadeia deixa
        if (plan.terms.length === MAX_TERMS) return; // o plano para no vigésimo semestre
        expect(plan.blocked).toEqual([]);
        expect(left).toBe(0);
        expect([...passed].toSorted()).toEqual([...codes].toSorted());
        expect(plan.remainingHours).toBe(
            sum(model.subjects.filter(({ code }) => !done.has(code)).map((item) => item.hours ?? 0))
        );
        expect(plan.remainingSemesters).toBeGreaterThanOrEqual(
            flowStatistics(model, state).remainingSemesters
        );
    });
});
