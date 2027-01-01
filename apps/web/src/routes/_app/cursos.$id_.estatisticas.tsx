import { noop, useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useHydrated, createFileRoute, notFound, rootRouteId } from '@tanstack/react-router';
import { useMemo } from 'react';

import { CourseSummary } from '#/components/curriculum/CourseSummary';
import { FlowStatisticsView } from '#/components/curriculum/FlowStatistics';
import { GraduationPlanner } from '#/components/curriculum/GraduationPlanner';
import { ErrorState } from '#/components/ErrorState';
import { MatrixSelector, MatrixSelectorSpace } from '#/components/graduation/MatrixSelector';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { QueryState } from '#/components/QueryState';
import { academicState, normalizeCurriculum } from '#/lib/curriculum/model';
import { buildCompletedMap, estimatedProgressBreakdown } from '#/lib/curriculum/progress';
import { flowStatistics, historyStatistics } from '#/lib/curriculum/statistics';
import { flowTarget, parseCourseId } from '#/lib/curriculum/target';
import { pendingElectives, withElectives } from '#/lib/graduation-plan';
import { currentRegularSemester } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { loadPersonal, loadQuery, stillComing } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { useCompletedSubjects, useUpdateSettings, useUserSettings } from '#/queries/settings';
import { approvedCodes } from '#/queries/subjects';

export const Route = createFileRoute('/_app/cursos/$id_/estatisticas')({
    params: {
        parse: ({ id }) => {
            const courseId = parseCourseId(id);
            if (courseId === null) throw notFound({ routeId: rootRouteId });
            return { id: courseId };
        },
        stringify: ({ id }) => ({ id: String(id) })
    },
    head: () => ({ meta: [{ title: 'Estatísticas do fluxo | Followw' }] }),
    loader: async ({ context: { queryClient }, params: { id } }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        const { ownCourse, entrySemester } = flowTarget(user, id);
        if (!ownCourse || !entrySemester) return;
        await Promise.all([
            loadQuery(queryClient, curriculumQueryOptions(id, entrySemester)).catch(noop),
            loadPersonal(queryClient, allClassroomsQueryOptions)
        ]);
    },
    staticData: {
        header: () => <BackHeader to="/perfil" title="Estatísticas do fluxo" />,
        wide: true
    },
    errorComponent: ErrorState,
    component: FlowStatisticsPage
});

function FlowStatisticsPage() {
    const hydrated = useHydrated();
    const { id } = Route.useParams();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { curriculumMatrixId } = useUserSettings();
    const updateSettings = useUpdateSettings();
    const { ownCourse, entrySemester, currentPeriod, totalWorkload } = flowTarget(user, id);
    const enabled = ownCourse && Boolean(entrySemester);
    const automatic = useQuery({
        ...curriculumQueryOptions(id, entrySemester ?? '', undefined, totalWorkload),
        enabled
    });
    const selectedId = automatic.data?.alternatives?.some(
        (option) => option.sigaa_id === curriculumMatrixId
    )
        ? curriculumMatrixId
        : undefined;
    const alternate = useQuery({
        ...curriculumQueryOptions(id, entrySemester ?? '', selectedId, totalWorkload),
        enabled: enabled && selectedId !== undefined
    });
    const matrix = selectedId !== undefined ? alternate : automatic;
    const history = useQuery({ ...allClassroomsQueryOptions, enabled });
    const { codes } = useCompletedSubjects();
    const completedCodes = useMemo(
        () => [...new Set([...approvedCodes(history.data ?? []), ...codes])],
        [history.data, codes]
    );
    const effectiveWorkload = useMemo(() => {
        if (!user || !matrix.data || selectedId === undefined) return user?.workload ?? null;
        const estimated = estimatedProgressBreakdown(
            matrix.data,
            buildCompletedMap(history.data, codes)
        );
        if (!estimated) return user.workload;
        return {
            total: estimated.total,
            pending_mandatory: estimated.pending.mandatory,
            pending_optional: estimated.pending.optional,
            pending_complementary: estimated.pending.complementary,
            mandatory: estimated.required.mandatory,
            optional: estimated.required.optional,
            complementary: estimated.required.complementary
        };
    }, [user, matrix.data, selectedId, history.data, codes]);
    const planning = useMemo(() => {
        if (!matrix.data || !history.data) return null;
        const model = normalizeCurriculum(matrix.data);
        const workload = effectiveWorkload;
        const limit = (selectedId !== undefined ? matrix.data : user)?.elective_max_workload;
        return {
            model,
            state: withElectives(
                academicState(history.data, currentPeriod, codes),
                pendingElectives(
                    {
                        workload,
                        elective_max_workload: limit ?? user?.elective_max_workload ?? null
                    },
                    history.data,
                    model
                )
            )
        };
    }, [matrix.data, history.data, currentPeriod, codes, effectiveWorkload, selectedId, user]);
    const flow = useMemo(
        () => (planning ? flowStatistics(planning.model, planning.state) : null),
        [planning]
    );
    const past = useMemo(
        () => (history.data ? historyStatistics(history.data) : undefined),
        [history.data]
    );

    if (!hydrated) return <LoadingText>Carregando estatísticas...</LoadingText>;
    if (!user || !enabled || !user.course)
        return (
            <p className="text-sm text-muted-foreground">
                As estatísticas ficam disponíveis no fluxo do seu próprio curso, com login.{' '}
                <Link to="/cursos/$id" params={{ id }} className="font-bold text-primary">
                    Voltar ao fluxo
                </Link>
            </p>
        );

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
                <CourseSummary
                    course={user.course}
                    matrixId={selectedId}
                    entrySemester={entrySemester}
                    totalWorkload={user.workload?.total}
                    unit={user.unit}
                    fetchCourse={false}
                />
                {stillComing(matrix) && <MatrixSelectorSpace />}
                {automatic.data && matrix.data && (
                    <MatrixSelector
                        automatic={automatic.data}
                        active={matrix.data}
                        matrixId={selectedId}
                        onChange={(next) =>
                            updateSettings.mutate({ body: { curriculumMatrixId: next } })
                        }
                    />
                )}
                <Link
                    to="/cursos/$id"
                    params={{ id }}
                    className="self-start text-sm font-semibold text-primary hover:underline"
                >
                    Ver fluxograma
                </Link>
            </div>
            <div className="flex flex-col gap-2 text-sm empty:hidden">
                <QueryState
                    query={matrix}
                    loading="Carregando matriz..."
                    error="Não foi possível carregar a matriz curricular."
                    stale="Não foi possível atualizar a matriz. Exibindo os dados salvos."
                />
                <QueryState
                    query={history}
                    loading="Carregando histórico..."
                    error="Histórico indisponível; não foi possível calcular as estatísticas."
                    stale="Não foi possível atualizar o histórico. Exibindo os dados salvos."
                />
            </div>
            {flow && (
                <FlowStatisticsView
                    flow={flow}
                    history={past}
                    user={user}
                    semester={currentRegularSemester(nowInBrasilia().date)}
                    manualCount={codes.size}
                />
            )}
            {planning && matrix.data && (
                <GraduationPlanner
                    model={planning.model}
                    state={planning.state}
                    semester={currentRegularSemester(nowInBrasilia().date)}
                    registration={user.registration}
                    curriculum={matrix.data}
                    workload={effectiveWorkload}
                    maxWorkload={
                        (selectedId !== undefined ? matrix.data.period_max_workload : undefined) ??
                        user.period_max_workload
                    }
                    completedCodes={completedCodes}
                />
            )}
        </div>
    );
}
