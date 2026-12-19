import { describe, expect, test } from 'bun:test';

import type { Grade } from '#/lib/wrapped/types';

import { buildExtraStories, NO_EXTRA_CARDS } from '#/components/wrapped/extra-stories';
import { buildWrapped, type LessonInput, type YearClassroom } from '#/lib/wrapped/build';
import {
    buildClassroomApproval,
    buildComparisons,
    cohortApprovalRate,
    filterComparisons
} from '#/lib/wrapped/compare';
import { availablePeriods, configuredPeriod, periodFromKey } from '#/lib/wrapped/period';
import { plannedSlotLessons } from '#/lib/wrapped/planned';
import { estimateCourseProgress } from '#/lib/wrapped/progress';

const period = periodFromKey('2026');
if (!period) throw new Error('período inválido');

const aula = (dia: string, status: LessonInput['status'], inicio = '10:00:00'): LessonInput => ({
    occurred_on: dia,
    start_time: inicio,
    end_time: inicio === '10:00:00' ? '11:50:00' : '19:50:00',
    status,
    absences: status === 'falta' ? 2 : 0,
    marked: false
});

const turma = (extra: Partial<YearClassroom> = {}): YearClassroom => ({
    id: 't1',
    semester: '2026.1',
    code: 'CIC0001',
    name: 'Algoritmos',
    hours: 60,
    professors: [{ key: '1', name: 'Docente Um', photo: null }],
    grade: 'SS',
    schedule: '35T23',
    lessons: [],
    students: [],
    ...extra
});

const montar = (classrooms: YearClassroom[], integralization: number | null = 40) =>
    buildWrapped({
        period,
        today: '2026-12-01',
        registration: '1',
        classrooms,
        entrySemester: '2024.1',
        integralization,
        profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
    });

describe('Wrapped calculado no navegador', () => {
    test('conta matérias, horas e semestres só do período', () => {
        const wrapped = montar([turma(), turma({ id: 't2', code: 'CIC0002', semester: '2025.2' })]);
        expect(wrapped.subjects).toEqual({ count: 1, hours: 60, semesters: ['2026.1'] });
        expect(wrapped.campusYear).toBe(3);
    });

    test('presença em horas-aula e dia com mais faltas', () => {
        const wrapped = montar([
            turma({
                lessons: [
                    aula('2026-03-02', 'presente'),
                    aula('2026-03-03', 'falta'),
                    aula('2026-03-10', 'falta')
                ]
            })
        ]);
        expect(wrapped.attendance?.absences).toBe(4);
        expect(wrapped.attendance?.toughestWeekdays).toEqual([2]);
    });

    test('ignora aula futura e marcação do aluno', () => {
        const wrapped = montar([
            turma({
                lessons: [
                    aula('2026-03-02', 'presente'),
                    aula('2027-03-02', 'falta'),
                    { ...aula('2026-03-04', 'falta'), marked: true }
                ]
            })
        ]);
        expect(wrapped.attendance?.absences).toBe(0);
    });

    test('sem nenhuma personalidade rara, a pessoa é Ritmo Constante', () => {
        const wrapped = montar([turma({ grade: 'MM', schedule: '35T23' })], 10);
        expect(wrapped.persona.key).toBe('constante');
    });

    test('desbloqueia Lenda do Sábado e Quase Lá', () => {
        const wrapped = montar([turma({ grade: 'MM', schedule: '7M12' })], 95);
        expect(wrapped.unlockedPersonas.map((persona) => persona.key)).toEqual([
            'sabado',
            'quase_la'
        ]);
    });

    test('colegas ordenados por turmas em comum, sem a própria pessoa', () => {
        const alunos = [
            { key: '1', name: 'Eu', photo: null },
            { key: '2', name: 'Bia', photo: null },
            { key: '3', name: 'Caio', photo: null }
        ];
        const wrapped = montar([
            turma({ students: alunos }),
            turma({ id: 't2', code: 'CIC0002', students: [alunos[0]!, alunos[2]!] })
        ]);
        expect(wrapped.classmates?.total).toBe(2);
        expect(wrapped.classmates?.top[0]?.name).toBe('Caio');
    });

    test('menções: conta, melhor e pendentes', () => {
        const wrapped = montar([turma(), turma({ id: 't2', code: 'B', grade: null })]);
        expect(wrapped.grades?.counts).toEqual([{ grade: 'SS', count: 1 }]);
        expect(wrapped.grades?.pending).toBe(1);
    });
});

describe('Período do Wrapped', () => {
    test('ano e semestre válidos; texto inválido cai no padrão', () => {
        expect(periodFromKey('2026')?.semesters).toEqual(['2026.1', '2026.2']);
        // semestral desabilitado por enquanto
        expect(periodFromKey('2026.2')).toBeNull();
        expect(configuredPeriod('2026.2').key).toBe('2026');
        expect(periodFromKey('abc')).toBeNull();
        expect(configuredPeriod('2027').year).toBe(2027);
        expect(configuredPeriod('auto').semesters.length).toBeGreaterThan(0);
    });

    test('períodos disponíveis: só anos, do mais novo ao mais antigo', () => {
        expect(availablePeriods(['2025.2', '2026.1', '2026.1']).map((item) => item.key)).toEqual([
            '2026',
            '2025'
        ]);
    });

    test.each(['2022', '2023', '2024', '2025', '2026'])(
        'o ano %s junta o .1 e o .2 e só eles',
        (year) => {
            const period = periodFromKey(year)!;
            expect(period.semesters).toEqual([`${year}.1`, `${year}.2`]);
            const semesters = [1, 2, 3].flatMap((n) => [
                `${Number(year) - 1}.${n}`,
                `${year}.${n}`,
                `${Number(year) + 1}.${n}`
            ]);
            expect(availablePeriods(semesters).map((item) => item.key)).toContain(year);
        }
    );
});

describe('Wrapped anual junta os semestres do ano', () => {
    const todas = ['2022', '2023', '2024', '2025', '2026'].flatMap((ano) =>
        ['1', '2', '3'].map((n) =>
            turma({ id: `${ano}.${n}`, code: `CIC${ano}${n}`, semester: `${ano}.${n}`, hours: 60 })
        )
    );

    test.each(['2022', '2023', '2024', '2025', '2026'])(
        '%s: matérias do .1 e do .2, sem misturar outros anos',
        (ano) => {
            const wrapped = buildWrapped({
                period: periodFromKey(ano)!,
                today: '2027-06-01',
                registration: '1',
                classrooms: todas,
                entrySemester: '2022.1',
                integralization: null,
                profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
            });
            expect(wrapped.subjects.semesters).toEqual([`${ano}.1`, `${ano}.2`]);
            expect(wrapped.subjects.count).toBe(2);
            expect(wrapped.subjects.hours).toBe(120);
        }
    );
});

describe('Progresso no curso e comparativos públicos', () => {
    const periodo = periodFromKey('2026')!;
    const turmas = (grades: (Grade | null)[], semester = '2026.1') =>
        grades.map((grade) => ({ semester, hours: 60, grade, current: grade === null }));

    test('estima começo e fim pelas aprovações do período e pela previsão', () => {
        const progresso = estimateCourseProgress({
            workload: { total: 3000, completed: 1500 },
            classrooms: turmas(['SS', 'MM', 'MI', null]),
            period: periodo
        });
        // aprovadas 120h, em curso 60h: começo 1380h (46%), fim 1560h (52%)
        expect(progresso).toEqual({ start: 46, end: 52, hours: 180 });
    });

    test('aprovação em semestre posterior desloca o começo, sem inflar o fim', () => {
        const progresso = estimateCourseProgress({
            workload: { total: 3000, completed: 1500 },
            classrooms: [...turmas(['SS']), ...turmas(['SS', 'SS'], '2027.1')],
            period: periodo
        });
        expect(progresso).toEqual({ start: 44, end: 46, hours: 60 });
    });

    test('sem carga horária ou sem avanço, não há carta', () => {
        expect(
            estimateCourseProgress({ workload: null, classrooms: [], period: periodo })
        ).toBeNull();
        expect(
            estimateCourseProgress({
                workload: { total: 3000, completed: 1500 },
                classrooms: turmas(['MI']),
                period: periodo
            })
        ).toBeNull();
    });

    test('ritmo pelo fluxo padrão e taxa de aprovação do curso, só com dado público', () => {
        const comparativo = buildComparisons({
            progress: { start: 40, end: 52, hours: 360 },
            minSemesters: 8,
            grades: ['SS', 'MM', 'MI', 'SS'],
            period: periodo,
            metrics: { approvalRate: 53.68, year: 2025 }
        });
        expect(comparativo?.pace).toEqual({ yours: 12, standard: 25 });
        expect(comparativo?.approval).toEqual({ yours: 75, course: 54, year: 2025 });
    });

    test('com poucas turmas ou sem dado do curso, omite o comparativo', () => {
        expect(
            buildComparisons({
                progress: null,
                minSemesters: null,
                grades: ['SS', 'MM'],
                period: periodo,
                metrics: { approvalRate: 60, year: 2025 }
            })
        ).toBeNull();
    });

    test('Foguete da Integralização com 20 pontos ou mais no ano', () => {
        const wrapped = buildWrapped({
            period: periodo,
            today: '2026-12-01',
            registration: '1',
            classrooms: [turma({ grade: 'MM' })],
            entrySemester: '2024.1',
            integralization: 50,
            courseProgress: { start: 30, end: 52, hours: 700 },
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        });
        expect(wrapped.unlockedPersonas.map((persona) => persona.key)).toContain('foguete');
    });

    test('aulas cedo e à noite previstas substituem a contagem da chamada', () => {
        const wrapped = buildWrapped({
            period: periodo,
            today: '2026-12-01',
            registration: '1',
            classrooms: [turma({ lessons: [aula('2026-03-02', 'presente')] })],
            entrySemester: '2024.1',
            integralization: 10,
            planned: { morning: 31, night: 42 },
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        });
        expect(wrapped.attendance?.morning).toBe(31);
        expect(wrapped.attendance?.night).toBe(42);
    });
});

describe('Aulas previstas pelo calendário', () => {
    test('conta só os dias de aula do semestre, no turno da turma', () => {
        const cedo = plannedSlotLessons([{ semester: '2026.1', schedule: '2M12' }], '2026-12-01');
        const noite = plannedSlotLessons([{ semester: '2026.1', schedule: '2N12' }], '2026-12-01');
        expect(cedo.night).toBe(0);
        expect(noite.morning).toBe(0);
        expect(cedo.morning).toBeGreaterThan(8);
        expect(cedo.morning).toBeLessThan(25);
        expect(noite.night).toBe(cedo.morning);
    });

    test('só até hoje e sem turma sem horário', () => {
        const antes = plannedSlotLessons([{ semester: '2026.1', schedule: '2M12' }], '2026-03-10');
        const tudo = plannedSlotLessons([{ semester: '2026.1', schedule: '2M12' }], '2026-12-01');
        expect(antes.morning).toBeLessThan(tudo.morning);
        expect(plannedSlotLessons([{ semester: '2026.1', schedule: null }], '2026-12-01')).toEqual({
            morning: 0,
            night: 0
        });
    });
});

describe('Dados das cartas extras', () => {
    const dias = (inicio: number, quantidade: number, status: LessonInput['status'] = 'presente') =>
        Array.from({ length: quantidade }, (_, i) =>
            aula(`2026-03-${String(inicio + i).padStart(2, '0')}`, status)
        );
    const montarExtras = (classrooms: YearClassroom[]) =>
        buildWrapped({
            period: periodFromKey('2026')!,
            today: '2026-12-01',
            registration: '1',
            classrooms,
            entrySemester: '2024.1',
            integralization: 10,
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        }).extras;

    test('dia e mês mais cheios, só com aulas suficientes', () => {
        const extras = montarExtras([turma({ lessons: dias(2, 12) })]);
        expect(extras.busiestMonth).toEqual({ month: 3, lessons: 12 });
        // 12 dias seguidos não bastam para um dia da semana chegar a 10 aulas
        expect(extras.busiestDay).toBeNull();
        const segundas = Array.from({ length: 12 }, (_, i) => {
            const data = new Date(Date.UTC(2026, 2, 2 + i * 7));
            return aula(data.toISOString().slice(0, 10), 'presente');
        });
        expect(montarExtras([turma({ lessons: segundas })]).busiestDay).toEqual({
            weekday: 1,
            lessons: 12
        });
        expect(montarExtras([turma({ lessons: dias(2, 3) })]).busiestMonth).toBeNull();
    });

    test('maior sequência de dias sem falta, interrompida pela falta', () => {
        const aulas = [...dias(2, 6), aula('2026-03-09', 'falta'), ...dias(10, 7)];
        const extras = montarExtras([turma({ lessons: aulas })]);
        expect(extras.streak).toEqual({ days: 7, from: '2026-03-10', to: '2026-03-16' });
        expect(montarExtras([turma({ lessons: dias(2, 3) })]).streak).toBeNull();
    });

    test('dias de aula e horas em sala contam só as presenças registradas', () => {
        const aulas = [...dias(2, 8), aula('2026-03-12', 'falta')];
        const extras = montarExtras([turma({ lessons: aulas })]);
        expect(extras.campusDays).toEqual({ days: 8 });
        expect(extras.hours?.hours).toBeGreaterThanOrEqual(8);
        expect(montarExtras([turma({ lessons: dias(2, 3) })]).campusDays).toBeNull();
    });

    test('linha do tempo só com mais de um semestre', () => {
        expect(montarExtras([turma()]).timeline).toEqual([]);
        const duas = montarExtras([
            turma(),
            turma({ id: 't2', code: 'B', semester: '2026.2', grade: 'MM' })
        ]);
        expect(duas.timeline).toEqual([
            { semester: '2026.1', subjects: 1, hours: 60, ss: 1 },
            { semester: '2026.2', subjects: 1, hours: 60, ss: 0 }
        ]);
    });
});

describe('Cartas extras: falta parcial', () => {
    const extras = (lessons: LessonInput[]) =>
        buildWrapped({
            period,
            today: '2026-12-01',
            registration: '1',
            classrooms: [turma({ lessons })],
            entrySemester: '2024.1',
            integralization: 40,
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        }).extras;

    test('presença com falta parcial quebra a sequência e desconta das horas', () => {
        const dias = ['09', '10', '11', '12', '13', '16', '17'].map((dia) =>
            aula(`2026-03-${dia}`, 'presente')
        );
        // 2h de aula com 1 falta: foi à aula, mas faltou a uma das horas
        dias[3] = { ...dias[3], absences: 1 };
        const resultado = extras([
            ...dias,
            ...dias.map((a) => ({ ...a, occurred_on: a.occurred_on.replace('-03-', '-04-') }))
        ]);
        // 13, 16 e 17/03 seguem com 09, 10 e 11/04; a falta parcial de 12/04 fecha a sequência
        expect(resultado.streak).toEqual({ days: 6, from: '2026-03-13', to: '2026-04-11' });
        // 14 aulas de 2h = 28, menos a hora faltada em cada uma das 2 aulas parciais
        expect(resultado.hours?.hours).toBe(26);
        expect(resultado.campusDays?.days).toBe(14);
    });

    test('o dia da falta total não conta como dia de aula presente', () => {
        const aulas = [
            ...['09', '10', '11', '12', '13', '16', '17', '18'].map((dia) =>
                aula(`2026-03-${dia}`, 'presente')
            ),
            aula('2026-03-19', 'falta')
        ];
        expect(extras(aulas).campusDays).toEqual({ days: 8 });
    });
});

describe('Cartas extras: chamada incompleta', () => {
    const dias = (inicio: number, quantas: number, status: LessonInput['status']) =>
        Array.from({ length: quantas }, (_, i) =>
            aula(`2026-03-${String(inicio + i).padStart(2, '0')}`, status)
        );
    const extras = (classrooms: YearClassroom[]) =>
        buildWrapped({
            period,
            today: '2026-12-01',
            registration: '1',
            classrooms,
            entrySemester: '2024.1',
            integralization: 40,
            profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
        }).extras;

    test('turma em que o professor quase não lançou chamada fica fora das cartas extras', () => {
        const completa = turma({ id: 'a', lessons: dias(2, 12, 'presente') });
        const vazia = turma({
            id: 'b',
            code: 'CIC0002',
            lessons: [...dias(2, 3, 'presente'), ...dias(5, 10, 'nao_registrada')]
        });
        const so = extras([completa]);
        const com = extras([completa, vazia]);
        // a turma vazia não soma dias nem horas: o resultado é o da turma completa sozinha
        expect(com.campusDays).toEqual(so.campusDays);
        expect(com.hours).toEqual(so.hours);
        expect(extras([vazia]).campusDays).toBeNull();
    });

    test('turma com a maior parte da chamada lançada continua valendo', () => {
        const quase = turma({
            lessons: [...dias(2, 9, 'presente'), ...dias(12, 3, 'nao_registrada')]
        });
        expect(extras([quase]).campusDays).toEqual({ days: 9 });
    });
});

describe('Interruptores das cartas extras', () => {
    const wrapped = buildWrapped({
        period: periodFromKey('2026')!,
        today: '2026-12-01',
        registration: '1',
        classrooms: [
            turma({
                lessons: Array.from({ length: 12 }, (_, i) =>
                    aula(`2026-03-${String(2 + i).padStart(2, '0')}`, 'presente')
                )
            }),
            turma({ id: 't2', code: 'B', semester: '2026.2' })
        ],
        entrySemester: '2024.1',
        integralization: 10,
        profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
    });
    const arquivo = (slug: string) => slug;

    test('desligadas por padrão: nenhuma carta extra entra', () => {
        const cartas = buildExtraStories(wrapped, NO_EXTRA_CARDS, arquivo);
        expect(Object.values(cartas).every((carta) => carta === false)).toBe(true);
    });

    test('cada interruptor liga só a sua carta', () => {
        const cartas = buildExtraStories(wrapped, { ...NO_EXTRA_CARDS, timeline: true }, arquivo);
        expect(cartas.timeline).not.toBe(false);
        expect(cartas.busyDay).toBe(false);
        expect(cartas.busyMonth).toBe(false);
        expect(cartas.streak).toBe(false);
    });

    test('ligada sem dado suficiente, a carta não aparece', () => {
        const vazio = buildWrapped({
            period: periodFromKey('2026')!,
            today: '2026-12-01',
            registration: '1',
            classrooms: [turma()],
            entrySemester: null,
            integralization: null,
            profile: { firstName: 'Ana', photo: null, course: null, period: null }
        });
        const todas = {
            busyDay: true,
            busyMonth: true,
            streak: true,
            timeline: true,
            campusDays: true,
            hours: true
        };
        expect(
            Object.values(buildExtraStories(vazio, todas, arquivo)).every((c) => c === false)
        ).toBe(true);
    });
});

test('a retrospectiva sobrevive ao salvamento local (JSON sem perda)', () => {
    const wrapped = buildWrapped({
        period: periodFromKey('2026')!,
        today: '2026-12-01',
        registration: '1',
        classrooms: [
            turma({
                lessons: Array.from({ length: 12 }, (_, i) =>
                    aula(`2026-03-${String(2 + i).padStart(2, '0')}`, 'presente')
                )
            }),
            turma({ id: 't2', code: 'B', semester: '2026.2' })
        ],
        entrySemester: '2024.1',
        integralization: 10,
        profile: { firstName: 'Ana', photo: null, course: null, period: 5 }
    });
    expect(JSON.parse(JSON.stringify(wrapped))).toEqual(wrapped);
});

describe('Comparativos ligados e desligados no painel', () => {
    const comparisons = {
        pace: { yours: 10, standard: 12.5 },
        approval: { yours: 78, course: 48, year: 2025 }
    };
    test('os dois ligados mantêm tudo', () => {
        expect(filterComparisons(comparisons, { pace: true, approval: true })).toEqual({
            ...comparisons,
            classrooms: null
        });
    });
    test('desligar um tira só ele; os dois, tudo', () => {
        expect(filterComparisons(comparisons, { pace: false, approval: true })).toEqual({
            pace: null,
            approval: comparisons.approval,
            classrooms: null
        });
        expect(
            filterComparisons(comparisons, { pace: true, approval: false })?.approval
        ).toBeNull();
        expect(filterComparisons(comparisons, { pace: false, approval: false })).toBeNull();
        expect(filterComparisons(null, { pace: true, approval: true })).toBeNull();
    });
});

describe('Aprovação contra os alunos das mesmas turmas', () => {
    test('tira trancados e quem ainda cursa; soma aprovados por nota', () => {
        expect(
            cohortApprovalRate([
                { situation: 'aprovado', percentage: 60 },
                { situation: 'aprovado_por_nota', percentage: 10 },
                { situation: 'reprovado_por_faltas', percentage: 10 },
                { situation: 'trancado', percentage: 15 },
                { situation: 'matriculado', percentage: 5 }
            ])
        ).toBeCloseTo(87.5, 5);
        expect(cohortApprovalRate([])).toBeNull();
        expect(cohortApprovalRate([{ situation: 'trancado', percentage: 100 }])).toBeNull();
    });

    const turma = (grade: Grade | null, rate: number | null, students = 0) => ({
        grade,
        rate,
        students
    });

    test('só entram turmas com menção e estatística, no mínimo 3', () => {
        expect(buildClassroomApproval([turma('SS', 80), turma('MI', 70)])).toBeNull();
        const result = buildClassroomApproval([
            turma('SS', 80),
            turma('MI', 60),
            turma('MM', 70),
            turma('MS', null),
            turma(null, 90)
        ]);
        expect(result).toEqual({ yours: 67, everyone: 70, count: 3, of: 5 });
    });

    test('pesa pelo tamanho da turma quando todas têm a lista de alunos', () => {
        const result = buildClassroomApproval([
            turma('SS', 100, 10),
            turma('SS', 50, 30),
            turma('MM', 50, 10)
        ]);
        expect(result?.everyone).toBe(60);
    });
});
