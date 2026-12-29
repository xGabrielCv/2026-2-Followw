import type { components } from '#/queries/schema.gen';

import { api } from '#/queries/api';

export type CourseCurriculum = components['schemas']['CourseCurriculum'];
export type CurriculumSubject = components['schemas']['CurriculumSubject'];
export const shiftLabels: Record<NonNullable<CourseCurriculum['shift']>, string> = {
    D: 'Diurno',
    N: 'Noturno'
};

export const curriculumQueryOptions = (
    courseId: number,
    entrySemester: string,
    matrixId?: number,
    totalWorkload?: number | null,
    // curso que não é o do aluno: vale a matriz ativa mais recente
    latestActive?: boolean
) =>
    api.queryOptions('get', '/public/courses/{course_id}/curriculum', {
        params: {
            path: { course_id: courseId },
            query: {
                entry_semester: entrySemester,
                ...(matrixId ? { curriculum_sigaa_id: matrixId } : {}),
                ...(totalWorkload ? { total_workload: totalWorkload } : {}),
                ...(latestActive && !matrixId ? { latest_active: true } : {})
            }
        }
    });
