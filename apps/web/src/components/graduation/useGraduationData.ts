import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import { useMemo } from 'react';

import type { CourseCurriculum } from '#/queries/curriculum';
import type { UserProfile } from '#/queries/me';

import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { buildCompletedMap, estimatedProgressBreakdown } from '#/lib/curriculum/progress';
import { flowTarget } from '#/lib/curriculum/target';
import { pendingElectives, withElectives } from '#/lib/graduation-plan';
import { currentRegularSemester } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { stillComing } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { useCompletedSubjects, useUpdateSettings, useUserSettings } from '#/queries/settings';
import { approvedCodes } from '#/queries/subjects';

function resolveEffectiveWorkload(
    user: UserProfile,
    matrix: CourseCurriculum,
    isCustomMatrix: boolean,
    completedMap: ReturnType<typeof buildCompletedMap>
): UserProfile['workload'] {
    const base = user.workload;
    const matrixTotal = matrix.total_workload;
    const sameTotal = base != null && matrixTotal != null && matrixTotal === base.total;
    // na matriz automática valem as pendências oficiais, mesmo se nenhuma tiver o total do SIGAA
    if (!isCustomMatrix && base) {
        const inferredOptional =
            sameTotal && matrixTotal != null && matrix.required_workload != null
                ? (matrix.optional_min_workload ??
                  Math.max(
                      0,
                      matrixTotal -
                          matrix.required_workload -
                          (matrix.complementary_min_workload ?? 0)
                  ))
                : null;
        return {
            ...base,
            mandatory: base.mandatory ?? (sameTotal ? matrix.required_workload : null) ?? null,
            optional: base.optional ?? inferredOptional,
            complementary:
                base.complementary ?? (sameTotal ? matrix.complementary_min_workload : null) ?? null
        };
    }
    const estimated = estimatedProgressBreakdown(matrix, completedMap);
    if (!estimated) return isCustomMatrix ? null : base;
    return {
        total: estimated.total,
        pending_mandatory: estimated.pending.mandatory,
        pending_optional: estimated.pending.optional,
        pending_complementary: estimated.pending.complementary,
        mandatory: estimated.required.mandatory,
        optional: estimated.required.optional,
        complementary: estimated.required.complementary
    };
}

/** Os dados do aluno para planejar a formatura; tudo calculado no aparelho. */
export function useGraduationData() {
    const hydrated = useHydrated();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { curriculumMatrixId } = useUserSettings();
    const updateSettings = useUpdateSettings();
    const courseId = user?.course?.id ?? 0;
    const { ownCourse, entrySemester, currentPeriod, totalWorkload } = flowTarget(user, courseId);
    const enabled = Boolean(user) && ownCourse && Boolean(entrySemester);
    const automatic = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester ?? '', undefined, totalWorkload),
        enabled
    });
    const selectedId = automatic.data?.alternatives?.some(
        (option) => option.sigaa_id === curriculumMatrixId
    )
        ? curriculumMatrixId
        : undefined;
    const alternate = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester ?? '', selectedId, totalWorkload),
        enabled: enabled && selectedId !== undefined
    });
    const activeMatrix = selectedId !== undefined ? alternate.data : automatic.data;
    const matrixQuery = selectedId !== undefined ? alternate : automatic;
    const history = useQuery({ ...allClassroomsQueryOptions, enabled });
    const { codes } = useCompletedSubjects();
    const completedCodes = useMemo(
        () => [...new Set([...approvedCodes(history.data ?? []), ...codes])],
        [history.data, codes]
    );
    const completedMap = useMemo(
        () => buildCompletedMap(history.data, codes),
        [history.data, codes]
    );
    const effectiveWorkload = useMemo(() => {
        if (!user || !activeMatrix) return user?.workload ?? null;
        return resolveEffectiveWorkload(user, activeMatrix, selectedId !== undefined, completedMap);
    }, [user, activeMatrix, selectedId, completedMap]);
    const effectiveUser = useMemo(() => {
        if (!user) return user;
        if (!activeMatrix || selectedId === undefined) {
            return { ...user, workload: effectiveWorkload };
        }
        return {
            ...user,
            workload: effectiveWorkload,
            elective_max_workload: activeMatrix.elective_max_workload ?? user.elective_max_workload,
            period_max_workload: activeMatrix.period_max_workload ?? user.period_max_workload,
            min_semesters: activeMatrix.min_semesters ?? user.min_semesters,
            max_semesters: activeMatrix.max_semesters ?? user.max_semesters
        };
    }, [user, activeMatrix, selectedId, effectiveWorkload]);
    const planning = useMemo(() => {
        if (!activeMatrix || !history.data) return null;
        const model = normalizeCurriculum(activeMatrix);
        const state = academicState(history.data, currentPeriod, codes);
        return {
            model,
            state: withElectives(
                state,
                effectiveUser ? pendingElectives(effectiveUser, history.data, model) : undefined
            )
        };
    }, [activeMatrix, history.data, currentPeriod, codes, effectiveUser]);
    const status = !hydrated
        ? ('loading' as const)
        : !user
          ? ('login' as const)
          : !enabled
            ? ('unavailable' as const)
            : matrixQuery.isLoadingError || history.isLoadingError
              ? ('error' as const)
              : planning
                ? ('ready' as const)
                : ('loading' as const);
    return {
        status,
        user: effectiveUser,
        rawUser: user,
        workload: effectiveWorkload,
        /** as horas vêm da matriz e do histórico, não do perfil do SIGAA */
        estimatedHours: effectiveWorkload != null && (selectedId !== undefined || !user?.workload),
        matrix: activeMatrix,
        matrixQuery,
        historyQuery: history,
        matrixComing: enabled && (!hydrated || stillComing(matrixQuery)),
        automaticMatrix: hydrated ? automatic.data : undefined,
        selectedMatrixId: selectedId,
        setMatrixId: (next?: number) => {
            if (!user) return;
            updateSettings.mutate({ body: { curriculumMatrixId: next } });
        },
        history: history.data,
        planning,
        completedCodes,
        semester: currentRegularSemester(nowInBrasilia().date),
        retry: () => {
            void automatic.refetch();
            if (selectedId !== undefined) void alternate.refetch();
            void history.refetch();
        }
    };
}

export type GraduationData = ReturnType<typeof useGraduationData>;
