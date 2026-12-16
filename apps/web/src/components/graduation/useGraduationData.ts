import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import { useMemo } from 'react';

import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { flowTarget } from '#/lib/curriculum/target';
import { currentRegularSemester } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { meQueryOptions } from '#/queries/me';
import { useCompletedSubjects } from '#/queries/settings';
import { approvedCodes } from '#/queries/subjects';

/** Os dados do aluno para planejar a formatura; tudo calculado no aparelho. */
export function useGraduationData() {
    const hydrated = useHydrated();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const courseId = user?.course?.id ?? 0;
    const { ownCourse, entrySemester, currentPeriod, totalWorkload } = flowTarget(user, courseId);
    const enabled = Boolean(user) && ownCourse && Boolean(entrySemester);
    const matrix = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester ?? '', undefined, totalWorkload),
        enabled
    });
    const history = useQuery({ ...allClassroomsQueryOptions, enabled });
    const { codes } = useCompletedSubjects();
    const completedCodes = useMemo(
        () => [...new Set([...approvedCodes(history.data ?? []), ...codes])],
        [history.data, codes]
    );
    const planning = useMemo(() => {
        if (!matrix.data || !history.data) return null;
        const model = normalizeCurriculum(matrix.data);
        return { model, state: academicState(history.data, currentPeriod, codes) };
    }, [matrix.data, history.data, currentPeriod, codes]);
    const status = !hydrated
        ? ('loading' as const)
        : !user
          ? ('login' as const)
          : !enabled
            ? ('unavailable' as const)
            : matrix.isLoadingError || history.isLoadingError
              ? ('error' as const)
              : planning
                ? ('ready' as const)
                : ('loading' as const);
    return {
        status,
        user,
        matrix: matrix.data,
        history: history.data,
        planning,
        completedCodes,
        semester: currentRegularSemester(nowInBrasilia().date),
        retry: () => {
            void matrix.refetch();
            void history.refetch();
        }
    };
}

export type GraduationData = ReturnType<typeof useGraduationData>;
