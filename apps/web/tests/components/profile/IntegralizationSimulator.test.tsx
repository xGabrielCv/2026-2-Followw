import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';
import type { CourseCurriculum } from '#/queries/curriculum';
import type { UserProfile } from '#/queries/me';

import { IntegralizationSimulator } from '#/components/profile/IntegralizationSimulator';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { meQueryOptions } from '#/queries/me';

import { useDom } from '../../helpers/dom';
import { userProfile } from '../../helpers/profile';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const MATRIX: CourseCurriculum = {
    sigaa_id: 1,
    code: '1/1',
    course_id: 1,
    entry_semester: '2025.1',
    valid_from: '2020.1',
    active: true,
    matrix: 'CURSO SINTÉTICO',
    shift: 'D',
    degree: 'Bacharelado',
    modality: 'Presencial',
    total_workload: 1000,
    required_workload: 700,
    optional_min_workload: 200,
    complementary_min_workload: 100,
    elective_max_workload: 60,
    alternatives: [],
    periods: [
        {
            period: 1,
            subjects: [
                { code: 'A', name: 'FEITA', hours: 60 },
                { code: 'B', name: 'EM CURSO', hours: 60 }
            ]
        }
    ],
    complementary: []
};
const classroom = (code: string, current: boolean) =>
    ({
        id: code,
        number: '01',
        semester: current ? '2026.2' : '2026.1',
        current,
        status: current ? 'cursando' : 'concluido',
        grade: current ? null : 'MS',
        subject: { code, name: code, hours: 60, kind: 'mandatory' },
        professors: []
    }) as unknown as Classroom;
const classrooms = [classroom('A', false), classroom('B', true)];

function open(overrides: Partial<UserProfile>) {
    const user = userProfile({ entry_semester: '2025.1', ...overrides });
    const client = new QueryClient({
        defaultOptions: { queries: { enabled: false, retry: false, staleTime: Infinity } }
    });
    client.setQueryData(meQueryOptions.queryKey, user);
    client.setQueryData(
        curriculumQueryOptions(1, '2025.1', undefined, user.workload?.total).queryKey,
        MATRIX
    );
    return (
        dom.testing.render(
            <QueryClientProvider client={client}>
                <IntegralizationSimulator
                    user={user}
                    classrooms={classrooms}
                    semester="2026.2"
                    onBack={() => {}}
                />
            </QueryClientProvider>
        ).container.textContent ?? ''
    );
}

test('sem as horas do SIGAA, a projeção estima pela matriz e diz isso', () => {
    const text = open({ workload: null });
    expect(text).toContain('estimadas pela matriz e pelo seu histórico');
    // 60h feitas de 1.000h, e mais 60h da matéria em curso
    expect(text).toContain('60h de 1.000h');
    expect(text).toContain('120h de 1.000h');
    expect(text).not.toContain('SIGAA exibe');
    expect(text).not.toContain('SIGAA estimado');
    expect(text).not.toContain('O SIGAA não informou');
});

test('com as horas do SIGAA, valem as dele', () => {
    const text = open({
        integralization: 35,
        workload: {
            total: 1000,
            pending_mandatory: 500,
            pending_optional: 100,
            pending_complementary: 50
        }
    });
    expect(text).toContain('350h de 1.000h · SIGAA exibe 35%');
    expect(text).toContain('SIGAA estimado: 41%');
    expect(text).not.toContain('estimadas pela matriz');
});
