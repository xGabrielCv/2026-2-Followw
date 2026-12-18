import { describe, expect, test } from 'bun:test';

import { buildWrapped, type LessonInput, type YearClassroom } from '#/lib/wrapped/build';
import { availablePeriods, configuredPeriod, periodFromKey } from '#/lib/wrapped/period';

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
        expect(periodFromKey('2026.2')?.semesters).toEqual(['2026.2']);
        expect(periodFromKey('abc')).toBeNull();
        expect(configuredPeriod('2027').year).toBe(2027);
        expect(configuredPeriod('auto').semesters.length).toBeGreaterThan(0);
    });

    test('períodos disponíveis: anos e semestres, do mais novo ao mais antigo', () => {
        expect(availablePeriods(['2025.2', '2026.1', '2026.1']).map((item) => item.key)).toEqual([
            '2026',
            '2025',
            '2026.1',
            '2025.2'
        ]);
    });
});
