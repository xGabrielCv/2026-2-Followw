import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import type { SemesterCalendar } from '#/calendar';
import type { SemesterAlertConfig } from '#/queries/app-config';
import type { Classroom } from '#/queries/classrooms';
import type { OwnReview } from '#/queries/reviews';

import { appConfigQueryOptions } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomsQueryOptions } from '#/queries/classrooms';
import { meQueryOptions, type UserProfile } from '#/queries/me';
import { ownReviews } from '#/queries/reviews';

import { useDom } from '../../helpers/dom';

const dom = useDom();

let SemesterAlertPrompt: typeof import('#/components/profile/SemesterAlertPrompt').SemesterAlertPrompt;
let collectCurrentProfessors: typeof import('#/components/profile/SemesterAlertPrompt').collectCurrentProfessors;
let evaluateSemesterAlert: typeof import('#/components/profile/SemesterAlertPrompt').evaluateSemesterAlert;
let mergeSemesterClassrooms: typeof import('#/components/profile/SemesterAlertPrompt').mergeSemesterClassrooms;
let lastEndedRegularSemester: typeof import('#/components/profile/SemesterAlertPrompt').lastEndedRegularSemester;
let isPostSemesterWindow: typeof import('#/components/profile/SemesterAlertPrompt').isPostSemesterWindow;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({
        SemesterAlertPrompt,
        collectCurrentProfessors,
        evaluateSemesterAlert,
        mergeSemesterClassrooms,
        lastEndedRegularSemester,
        isPostSemesterWindow
    } = await import('#/components/profile/SemesterAlertPrompt'));
});

afterAll(() => restoreLayoutEffect?.());

afterEach(() => {
    dom.testing.cleanup();
    ownReviews.clear();
    window.localStorage.clear();
    window.sessionStorage.clear();
});

const baseAlert: SemesterAlertConfig = {
    enabled: true,
    always_on: false,
    preset: 'custom',
    title: 'Avalie seus professores do semestre',
    message: 'Ajude os próximos alunos.',
    mid_semester_enabled: true,
    mid_semester_every_n: 3,
    mid_semester_title: '50% do semestre: avalie seus professores',
    mid_semester_message: 'Como estão as aulas?',
    last_day_enabled: true,
    last_day_title: 'Último dia do semestre: avalie seus professores',
    last_day_message: 'Hoje encerra o semestre letivo.',
    first_day_enabled: true,
    first_day_title: 'Avalie seus professores do semestre anterior',
    first_day_message: 'Avalie suas turmas do semestre passado.',
    trigger_id: 'default',
    triggered_at: null
};

const sampleCalendar: SemesterCalendar = {
    semester: '2026.2',
    name: '2º Semestre de 2026',
    period: { start: '2026-08-03', end: '2026-12-20' },
    classes: { start: '2026-08-10', end: '2026-12-12', instructional_days: 100 },
    events: []
};

const classroom = (
    code: string,
    professors: Array<{ siape: number | null; name: string }>,
    semester = '2026.2'
): Classroom => ({
    id: `${semester}-${code}`,
    subject: { code, name: `Matéria ${code}` },
    semester,
    number: '01',
    schedule: '24M12',
    room: null,
    current: semester === '2026.2',
    grade: null,
    professors: professors.map((p) => ({
        ...p,
        unit: null,
        photo: null,
        url: null,
        email: null
    }))
});

const own = (id: string, subject?: string): OwnReview => ({
    id,
    token: 't'.repeat(64),
    rating: 80,
    subject
});

describe('SemesterAlertPrompt', () => {
    test('chave geral desliga todas as combinações de teste, campanhas e gatilhos', () => {
        const classrooms = [classroom('CIC0001', [{ siape: 101, name: 'Docente' }])];
        for (const always of [false, true])
            for (const trigger of ['default', 'campanha'])
                for (const percent of [0, 49, 50, 100]) {
                    expect(
                        evaluateSemesterAlert({
                            alert: {
                                ...baseAlert,
                                enabled: false,
                                always_on: always,
                                trigger_id: trigger
                            },
                            progress: { semester: '2026.2', percent },
                            classrooms,
                            reviews: {},
                            dismissed: {},
                            closedInSession: false
                        }).show
                    ).toBe(false);
                }
    });

    test('cadência mantém intervalo correto para todos os limites configuráveis', () => {
        const classrooms = [classroom('CIC0001', [{ siape: 101, name: 'Docente' }])];
        for (let every = 1; every <= 20; every++)
            for (let count = 1; count <= 61; count++) {
                const input = {
                    alert: { ...baseAlert, mid_semester_every_n: every },
                    progress: { semester: '2033.2', percent: 60 },
                    classrooms,
                    reviews: {},
                    dismissed: {},
                    closedInSession: false,
                    midOpenCount: count
                };
                expect(evaluateSemesterAlert(input).show).toBe((count - 1) % every === 0);
                expect(evaluateSemesterAlert({ ...input, closedInSession: true }).show).toBe(false);
                expect(
                    evaluateSemesterAlert({
                        ...input,
                        dismissed: { midDismissedSemester: '2033.2' }
                    }).show
                ).toBe(false);
            }
    });
    test('datas ausentes não disparam aviso automático e dispensas antigas não bloqueiam semestre futuro', () => {
        const classrooms = [classroom('HIS0001', [{ siape: 101, name: 'Docente' }], '2033.2')];
        const common = {
            alert: baseAlert,
            classrooms,
            reviews: {},
            dismissed: { midDismissedSemester: '2026.2' },
            closedInSession: false
        };
        expect(evaluateSemesterAlert({ ...common, progress: undefined }).show).toBe(false);
        expect(
            evaluateSemesterAlert({
                ...common,
                progress: { semester: '2033.2', percent: 60 },
                midOpenCount: 1
            }).mode
        ).toBe('mid');
        expect(
            evaluateSemesterAlert({
                ...common,
                alert: { ...baseAlert, trigger_id: 'nova-campanha' },
                progress: undefined
            }).mode
        ).toBe('manual');
    });
    test('collectCurrentProfessors agrupa todas as matérias do mesmo docente e conta avaliações por matéria', () => {
        const list = collectCurrentProfessors(
            [
                classroom('CIC0001', [
                    { siape: 101, name: 'Ana' },
                    { siape: null, name: 'Sem Siape' }
                ]),
                classroom('CIC0002', [
                    { siape: 101, name: 'Ana' },
                    { siape: 202, name: 'Bruno' }
                ])
            ],
            { '101': own('r1', 'CIC0001') }
        );
        expect(list.length).toBe(2);
        expect(list[0]).toMatchObject({
            siape: 101,
            evaluatedCount: 1,
            pendingCount: 1,
            evaluated: false,
            subjects: [
                { code: 'CIC0001', evaluated: true },
                { code: 'CIC0002', evaluated: false }
            ]
        });
        expect(list[1]).toMatchObject({
            siape: 202,
            evaluatedCount: 0,
            pendingCount: 1,
            evaluated: false
        });
    });

    test('exibe alerta manual apenas enquanto houver pendência e respeita trigger_id', () => {
        const classrooms = [
            classroom('CIC0001', [
                { siape: 101, name: 'Ana' },
                { siape: 202, name: 'Bruno' }
            ])
        ];
        const triggered: SemesterAlertConfig = {
            ...baseAlert,
            trigger_id: 'campanha-1',
            triggered_at: '2026-11-10T10:00:00Z'
        };

        const open = evaluateSemesterAlert({
            alert: triggered,
            progress: { semester: '2026.2', percent: 20 },
            classrooms,
            reviews: { '101': own('r1', 'CIC0001') },
            dismissed: {},
            closedInSession: false,
            midOpenCount: 2
        });
        expect(open.show).toBe(true);
        expect(open.mode).toBe('manual');
        expect(open.pendingCount).toBe(1);

        const done = evaluateSemesterAlert({
            alert: triggered,
            progress: { semester: '2026.2', percent: 20 },
            classrooms,
            reviews: { '101': own('r1', 'CIC0001'), '202': own('r2', 'CIC0001') },
            dismissed: {},
            closedInSession: false,
            midOpenCount: 2
        });
        expect(done.show).toBe(false);

        const dismissedSame = evaluateSemesterAlert({
            alert: triggered,
            progress: { semester: '2026.2', percent: 20 },
            classrooms,
            reviews: {},
            dismissed: { triggerId: 'campanha-1' },
            closedInSession: false,
            midOpenCount: 1
        });
        expect(dismissedSame.show).toBe(false);
    });

    test('50% do semestre usa cadência determinística a cada N aberturas e respeita always_on', () => {
        const classrooms = [classroom('CIC0001', [{ siape: 101, name: 'Ana' }])];

        expect(
            evaluateSemesterAlert({
                alert: { ...baseAlert, enabled: false, always_on: true },
                progress: undefined,
                classrooms: [],
                reviews: {},
                dismissed: { triggerId: 'default' },
                closedInSession: false,
                midOpenCount: 2
            }).show
        ).toBe(false);

        // Antes dos 50% não abre
        expect(
            evaluateSemesterAlert({
                alert: baseAlert,
                progress: { semester: '2026.2', percent: 49 },
                classrooms,
                reviews: {},
                dismissed: {},
                closedInSession: false,
                midOpenCount: 1
            }).show
        ).toBe(false);

        // Abertura #1, #2, #3, #4 com every_n = 3 -> mostra em #1 e #4
        expect(
            evaluateSemesterAlert({
                alert: baseAlert,
                progress: { semester: '2026.2', percent: 50 },
                classrooms,
                reviews: {},
                dismissed: {},
                closedInSession: false,
                midOpenCount: 1
            }).mode
        ).toBe('mid');

        expect(
            evaluateSemesterAlert({
                alert: baseAlert,
                progress: { semester: '2026.2', percent: 50 },
                classrooms,
                reviews: {},
                dismissed: {},
                closedInSession: false,
                midOpenCount: 2
            }).show
        ).toBe(false);

        expect(
            evaluateSemesterAlert({
                alert: baseAlert,
                progress: { semester: '2026.2', percent: 50 },
                classrooms,
                reviews: {},
                dismissed: {},
                closedInSession: false,
                midOpenCount: 4
            }).mode
        ).toBe('mid');
    });

    test('dispara versão de último dia e de primeiro dia usando docentes do semestre anterior', () => {
        const current = [classroom('CIC0001', [{ siape: 101, name: 'Ana' }], '2026.2')];
        const prev = [classroom('MAT0025', [{ siape: 303, name: 'Carlos' }], '2026.1')];

        const lastDay = evaluateSemesterAlert({
            alert: baseAlert,
            progress: { semester: '2026.2', percent: 100 },
            currentCalendar: sampleCalendar,
            today: '2026-12-12',
            classrooms: current,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(lastDay.show).toBe(true);
        expect(lastDay.mode).toBe('last_day');
        expect(lastDay.title).toBe(baseAlert.last_day_title);
        expect(lastDay.professors.map((p) => p.siape)).toEqual([101]);

        const firstDay = evaluateSemesterAlert({
            alert: baseAlert,
            progress: { semester: '2026.2', percent: 1 },
            currentCalendar: sampleCalendar,
            today: '2026-08-10',
            classrooms: current,
            previousClassrooms: prev,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(firstDay.show).toBe(true);
        expect(firstDay.mode).toBe('first_day');
        expect(firstDay.title).toBe(baseAlert.first_day_title);
        expect(firstDay.periodLabel).toBe('do semestre anterior');
        expect(firstDay.professors.map((p) => p.siape)).toEqual([303]);
    });

    test('o primeiro dia de um curso de verão não dispara o aviso do semestre anterior', () => {
        const summer: SemesterCalendar = {
            ...sampleCalendar,
            semester: '2026.4',
            classes: { start: '2027-01-11', end: '2027-02-17', instructional_days: 30 }
        };
        const result = evaluateSemesterAlert({
            alert: baseAlert,
            progress: { semester: '2026.4', percent: 3 },
            currentCalendar: summer,
            today: '2027-01-11',
            classrooms: [],
            previousClassrooms: [classroom('MAT0025', [{ siape: 303, name: 'Carlos' }], '2025.2')],
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(result.mode).not.toBe('first_day');
    });

    test('docente com várias matérias aparece uma vez e abre diálogo para escolher a matéria', async () => {
        const client = new QueryClient({
            defaultOptions: { queries: { retry: false, staleTime: Infinity } }
        });
        const profile: UserProfile = {
            registration: '251000000',
            name: 'Estudante',
            bio: null,
            course: null,
            entry_semester: '2025.1',
            unit: null,
            photo: null,
            integralization: null,
            workload: null,
            period_max_workload: null,
            ira: null,
            mp: null,
            level: 'Graduação'
        };
        client.setQueryData(meQueryOptions.queryKey, profile);
        client.setQueryData(appConfigQueryOptions.queryKey, {
            menu: {},
            links: { automatricula: null, monitor: null },
            flags: {},
            calendar: {},
            alert: { ...baseAlert, always_on: true }
        });
        const turmas = [
            classroom('FGA0030', [{ siape: 101, name: 'MAURICIO SERRANO' }]),
            classroom('FGA0124', [{ siape: 101, name: 'MAURICIO SERRANO' }])
        ];
        client.setQueryData(classroomsQueryOptions.queryKey, turmas);
        // o histórico completo só é buscado depois que o app assenta; aqui já está no cache
        client.setQueryData(allClassroomsQueryOptions.queryKey, turmas);

        const page = dom.testing.render(
            <QueryClientProvider client={client}>
                <SemesterAlertPrompt />
            </QueryClientProvider>
        );

        await dom.testing.waitFor(() => expect(page.getByText(/0\/2 avaliadas/)).toBeDefined());
        const original = page.getByRole('dialog');
        const cached = client.getQueryData<Record<string, unknown>>(appConfigQueryOptions.queryKey);
        client.setQueryData(appConfigQueryOptions.queryKey, { ...cached, menu: { achados: true } });
        await dom.testing.waitFor(() => expect(page.getByRole('dialog') === original).toBe(true));
        const profButton = page.getByRole('button', { name: /MAURICIO SERRANO/ });
        expect(profButton.textContent).toContain('FGA0030');
        expect(profButton.textContent).toContain('FGA0124');

        dom.testing.fireEvent.click(profButton);
        await dom.testing.waitFor(() =>
            expect(page.getByText('Escolha a matéria para avaliar')).toBeDefined()
        );
        expect(page.getAllByText('FGA0030').length).toBeGreaterThan(0);
        expect(page.getAllByText('FGA0124').length).toBeGreaterThan(0);
    });
});

describe('abrir a avaliação a partir do aviso', () => {
    function montar(turmas: Classroom[]) {
        const client = new QueryClient({
            defaultOptions: { queries: { retry: false, staleTime: Infinity } }
        });
        const profile = {
            registration: '251000000',
            name: 'Estudante',
            bio: null,
            course: null,
            entry_semester: '2025.1',
            unit: null,
            photo: null,
            integralization: null,
            workload: null,
            period_max_workload: null,
            ira: null,
            mp: null,
            level: 'Graduação'
        } as UserProfile;
        client.setQueryData(meQueryOptions.queryKey, profile);
        client.setQueryData(appConfigQueryOptions.queryKey, {
            menu: {},
            links: { automatricula: null, monitor: null },
            flags: {},
            calendar: {},
            alert: { ...baseAlert, always_on: true }
        });
        client.setQueryData(classroomsQueryOptions.queryKey, turmas);
        client.setQueryData(allClassroomsQueryOptions.queryKey, turmas);
        return dom.testing.render(
            <QueryClientProvider client={client}>
                <SemesterAlertPrompt />
            </QueryClientProvider>
        );
    }

    test('docente com uma matéria abre direto a avaliação desse docente', async () => {
        const page = montar([classroom('FGA0030', [{ siape: 101, name: 'MAURICIO SERRANO' }])]);
        await dom.testing.waitFor(() => expect(page.getByText(/0\/1 avaliada/)).toBeDefined());
        dom.testing.fireEvent.click(page.getByRole('button', { name: /MAURICIO SERRANO/ }));
        await dom.testing.waitFor(() => expect(page.getByText('Avaliar professor')).toBeDefined());
        expect(page.queryByText(/algo deu errado|erro/i)).toBeNull();
    });

    test('docente com várias matérias: escolher a matéria abre a avaliação', async () => {
        const page = montar([
            classroom('FGA0030', [{ siape: 101, name: 'MAURICIO SERRANO' }]),
            classroom('FGA0124', [{ siape: 101, name: 'MAURICIO SERRANO' }])
        ]);
        await dom.testing.waitFor(() => expect(page.getByText(/0\/2 avaliadas/)).toBeDefined());
        dom.testing.fireEvent.click(page.getByRole('button', { name: /MAURICIO SERRANO/ }));
        await dom.testing.waitFor(() =>
            expect(page.getByText('Escolha a matéria para avaliar')).toBeDefined()
        );
        dom.testing.fireEvent.click(page.getAllByRole('button', { name: /FGA0124/ }).at(-1)!);
        await dom.testing.waitFor(() => expect(page.getByText('Avaliar professor')).toBeDefined());
    });
});

test('duas abas não disputam a cadência do lembrete nem mudam a vez uma da outra', async () => {
    const { registerVisit, visitCount } = await import('#/components/profile/SemesterAlertPrompt');
    const first = registerVisit({}, '2031.1', 'aba1');
    const second = registerVisit(first, '2031.1', 'aba2');
    expect(registerVisit(second, '2031.1', 'aba1')).toBe(second);
    expect(visitCount(second, '2031.1', 'aba1')).toBe(1);
    expect(visitCount(second, '2031.1', 'aba2')).toBe(2);
    expect(registerVisit(second, '2031.2', 'aba1').midOpenCount).toBe(1);
});

describe('turmas do semestre para avaliar professores', () => {
    const turma = (id: string, semester: string, status: string) =>
        ({ id, semester, status }) as unknown as Classroom;

    test('inclui turmas já encerradas do semestre, sem repetir as abertas nem pegar trancadas', () => {
        const abertas = [turma('a', '2026.2', 'cursando')];
        const todas = [
            turma('a', '2026.2', 'cursando'),
            turma('b', '2026.2', 'concluido'),
            turma('c', '2026.2', 'trancado'),
            turma('d', '2026.1', 'concluido')
        ];
        const ids = mergeSemesterClassrooms(abertas, todas, '2026.2').map((item) => item.id);
        expect(ids).toEqual(['a', 'b']);
    });

    test('sem semestre definido mantém só as turmas abertas', () => {
        const abertas = [turma('a', '2026.2', 'cursando')];
        expect(mergeSemesterClassrooms(abertas, [turma('b', '2026.2', 'concluido')], '')).toEqual(
            abertas
        );
    });

    test('após o fim de 2026.2 detecta o último semestre encerrado e a janela de recesso', async () => {
        const { previousRegularSemester } = await import('#/lib/materials');
        expect(previousRegularSemester('2026.4')).toBe('2026.2');
        expect(previousRegularSemester('2027.1')).toBe('2026.2');
        expect(lastEndedRegularSemester('2026-12-21')).toBe('2026.2');
        expect(isPostSemesterWindow('2026-12-21')).toBe(true);
        expect(isPostSemesterWindow('2027-01-15')).toBe(true);
        expect(isPostSemesterWindow('2026-10-15')).toBe(false);
    });

    test('modo teste e campanha manual usam semestre anterior quando atual está vazio ou configurado', () => {
        const prev = [classroom('FGA0124', [{ siape: 404, name: 'Profa. Maria' }], '2026.2')];

        const autoFallback = evaluateSemesterAlert({
            alert: { ...baseAlert, always_on: true, target_semester: 'auto' },
            progress: undefined,
            classrooms: [],
            previousClassrooms: prev,
            previousSemester: '2026.2',
            isPostSemester: true,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(autoFallback.show).toBe(true);
        expect(autoFallback.periodLabel).toBe('do semestre anterior');
        expect(autoFallback.semesterLabel).toBe('2026.2');
        expect(autoFallback.professors.map((p) => p.siape)).toEqual([404]);

        const onlyCurrent = evaluateSemesterAlert({
            alert: { ...baseAlert, always_on: true, target_semester: 'current' },
            progress: undefined,
            classrooms: [],
            previousClassrooms: prev,
            previousSemester: '2026.2',
            isPostSemester: true,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(onlyCurrent.professors).toEqual([]);

        const manualPrev = evaluateSemesterAlert({
            alert: {
                ...baseAlert,
                trigger_id: 'campanha-pos',
                triggered_at: '2026-12-21T12:00:00Z',
                target_semester: 'previous'
            },
            progress: undefined,
            classrooms: [classroom('CIC0001', [{ siape: 101, name: 'Atual' }], '2026.4')],
            previousClassrooms: prev,
            previousSemester: '2026.2',
            isPostSemester: true,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(manualPrev.show).toBe(true);
        expect(manualPrev.mode).toBe('manual');
        expect(manualPrev.semesterLabel).toBe('2026.2');
        expect(manualPrev.professors.map((p) => p.siape)).toEqual([404]);
    });

    test('pós-semestre abre automaticamente no recesso e respeita dispensa por semestre', () => {
        const prev = [classroom('FGA0124', [{ siape: 404, name: 'Profa. Maria' }], '2026.2')];
        const result = evaluateSemesterAlert({
            alert: { ...baseAlert, post_semester_enabled: true },
            progress: undefined,
            today: '2026-12-21',
            classrooms: [],
            previousClassrooms: prev,
            previousSemester: '2026.2',
            isPostSemester: true,
            reviews: {},
            dismissed: {},
            closedInSession: false
        });
        expect(result.show).toBe(true);
        expect(result.mode).toBe('post_semester');
        expect(result.semesterLabel).toBe('2026.2');
        expect(result.periodLabel).toBe('do semestre anterior');

        const dismissed = evaluateSemesterAlert({
            alert: { ...baseAlert, post_semester_enabled: true },
            progress: undefined,
            today: '2026-12-21',
            classrooms: [],
            previousClassrooms: prev,
            previousSemester: '2026.2',
            isPostSemester: true,
            reviews: {},
            dismissed: { postSemesterDismissed: '2026.2' },
            closedInSession: false
        });
        expect(dismissed.show).toBe(false);
    });
});
