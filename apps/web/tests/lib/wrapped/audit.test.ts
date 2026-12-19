import { describe, expect, test } from 'bun:test';

import type { LessonInput, YearClassroom } from '#/lib/wrapped/build';
import type { Classroom } from '#/queries/classrooms';

import { buildAudit } from '#/lib/wrapped/audit';
import { classroomsSignature, reportedGrade } from '#/lib/wrapped/use-wrapped';

const listada = (extra: Partial<Classroom> = {}) =>
    ({
        id: 'a',
        semester: '2026.2',
        current: true,
        status: 'cursando',
        grade: null,
        reported_grade: null,
        subject: { code: 'CIC0001', name: 'Algoritmos' },
        ...extra
    }) as unknown as Classroom;

const aula = (dia: number, status: LessonInput['status']): LessonInput => ({
    occurred_on: `2026-09-${String(dia).padStart(2, '0')}`,
    start_time: '10:00:00',
    end_time: '11:50:00',
    status,
    absences: status === 'falta' ? 2 : 0,
    marked: false
});

const carregada = (
    extra: Partial<YearClassroom> = {}
): YearClassroom & { incomplete: boolean } => ({
    id: 'a',
    semester: '2026.2',
    code: 'CIC0001',
    name: 'Algoritmos',
    hours: 60,
    professors: [],
    grade: null,
    schedule: null,
    lessons: [],
    students: [],
    incomplete: false,
    ...extra
});

describe('conferência do Wrapped', () => {
    test('menção do relatório vale mesmo com a turma ainda atual', () => {
        expect(reportedGrade(listada({ reported_grade: 'SS' }))).toBe('SS');
        expect(reportedGrade(listada({ grade: 'MS', reported_grade: 'SS' }))).toBe('MS');
        expect(reportedGrade(listada())).toBeNull();
    });

    test('a assinatura muda quando o professor lança a menção', () => {
        const antes = classroomsSignature([listada()]);
        const depois = classroomsSignature([listada({ reported_grade: 'SS' })]);
        expect(depois).not.toBe(antes);
    });

    test('conta aulas com e sem chamada, sem futuras nem marcações do aluno', () => {
        const lessons = [
            ...Array.from({ length: 8 }, (_, i) => aula(i + 1, 'presente')),
            aula(9, 'nao_registrada'),
            aula(10, 'cancelada'),
            { ...aula(11, 'presente'), marked: true },
            { ...aula(28, 'presente'), occurred_on: '2027-01-01' }
        ];
        const audit = buildAudit({
            today: '2026-12-19',
            listed: [listada({ reported_grade: 'SS' })],
            loaded: [carregada({ lessons, grade: 'SS' })],
            metrics: { approvalRate: 70, year: 2025 }
        });
        const [row] = audit.classrooms;
        expect(row).toMatchObject({
            current: true,
            grade: 'SS',
            listedGrade: null,
            reportedGrade: 'SS',
            lessons: 10,
            registered: 8,
            notRegistered: 1,
            canceled: 1,
            reliableAttendance: true
        });
        expect(audit.publicMetrics?.year).toBe(2025);
    });
});
