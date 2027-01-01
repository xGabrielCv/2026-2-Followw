import { noop, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useHydrated, createFileRoute, notFound, rootRouteId } from '@tanstack/react-router';
import { useMemo } from 'react';

import { CourseSummary } from '#/components/curriculum/CourseSummary';
import { FlowStatisticsView } from '#/components/curriculum/FlowStatistics';
import { GraduationPlanner } from '#/components/curriculum/GraduationPlanner';
import { ErrorState } from '#/components/ErrorState';
import { MatrixSelector, MatrixSelectorSpace } from '#/components/graduation/MatrixSelector';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { QueryState } from '#/components/QueryState';
import { flowStatistics, historyStatistics } from '#/lib/curriculum/statistics';
import { flowTarget, parseCourseId } from '#/lib/curriculum/target';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { loadPersonal, loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { useCompletedSubjects } from '#/queries/settings';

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
        const { ownCourse, entrySemester, totalWorkload } = flowTarget(user, id);
        if (!ownCourse || !entrySemester) return;
        await Promise.all([
            loadQuery(
                queryClient,
                curriculumQueryOptions(id, entrySemester, undefined, totalWorkload)
            ).catch(noop),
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
    const { ownCourse, entrySemester } = flowTarget(user, id);

    if (!hydrated) return <LoadingText>Carregando estatísticas...</LoadingText>;
    if (!ownCourse || !entrySemester)
        return (
            <p className="text-sm text-muted-foreground">
                As estatísticas ficam disponíveis no fluxo do seu próprio curso, com login.{' '}
                <Link to="/cursos/$id" params={{ id }} className="font-bold text-primary">
                    Voltar ao fluxo
                </Link>
            </p>
        );
    return <OwnCourse id={id} />;
}

function OwnCourse({ id }: { id: number }) {
    const data = useGraduationData();
    const { user, planning, history, matrix, automaticMatrix, selectedMatrixId, semester } = data;
    const { codes } = useCompletedSubjects();
    const flow = useMemo(
        () => (planning ? flowStatistics(planning.model, planning.state) : null),
        [planning]
    );
    const past = useMemo(() => (history ? historyStatistics(history) : undefined), [history]);
    if (!user?.course) return null;

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
                <CourseSummary
                    course={user.course}
                    matrixId={selectedMatrixId}
                    entrySemester={user.entry_semester}
                    totalWorkload={data.rawUser?.workload?.total}
                    unit={user.unit}
                    fetchCourse={false}
                />
                {data.matrixComing && <MatrixSelectorSpace />}
                {automaticMatrix && matrix && (
                    <MatrixSelector
                        automatic={automaticMatrix}
                        active={matrix}
                        matrixId={selectedMatrixId}
                        onChange={data.setMatrixId}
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
                    query={data.matrixQuery}
                    loading="Carregando matriz..."
                    error="Não foi possível carregar a matriz curricular."
                    stale="Não foi possível atualizar a matriz. Exibindo os dados salvos."
                />
                <QueryState
                    query={data.historyQuery}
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
                    semester={semester}
                    manualCount={codes.size}
                />
            )}
            {planning && matrix && (
                <GraduationPlanner
                    model={planning.model}
                    state={planning.state}
                    semester={semester}
                    registration={user.registration}
                    curriculum={matrix}
                    workload={data.workload}
                    estimated={data.estimatedHours}
                    maxWorkload={user.period_max_workload}
                    completedCodes={data.completedCodes}
                />
            )}
        </div>
    );
}
