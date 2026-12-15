import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useHydrated } from '@tanstack/react-router';

import { AbsenceReportView } from '#/components/absences/AbsenceReportView';
import { ClassroomSummary } from '#/components/classroom/ClassroomSummary';
import {
    ErrorCard,
    ErrorState,
    SIGAA_DOWN_MESSAGE,
    StaleDataNotice
} from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { LoadingText } from '#/components/LoadingText';
import { withMarks } from '#/lib/lesson-marks';
import {
    allClassroomsQueryOptions,
    classroomFrequencyQueryOptions,
    useLessonMarks
} from '#/queries/classrooms';
import { loadPersonal, loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/faltas_/$id')({
    head: () => ({ meta: [{ title: 'Simulador de faltas | Followw' }] }),
    staticData: { header: () => <BackHeader to="/faltas" title="Simulador de faltas" /> },
    loader: async ({ context: { queryClient }, params }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        if (user) {
            await loadPersonal(queryClient, allClassroomsQueryOptions).catch(() => undefined);
            await loadPersonal(queryClient, classroomFrequencyQueryOptions(params.id)).catch(
                () => undefined
            );
        }
    },
    errorComponent: ErrorState,
    component: AbsencePage
});

function AbsencePage() {
    const { id } = Route.useParams();
    const hydrated = useHydrated();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: Boolean(user) });
    const frequency = useQuery({
        ...classroomFrequencyQueryOptions(id),
        enabled: Boolean(user)
    });
    const { marks, mark } = useLessonMarks(id);
    const classroom = classrooms.data?.find((item) => item.id === id);

    if (!user) return <LoginPromptCard />;
    if (!hydrated || classrooms.isPending || frequency.isPending)
        return <LoadingText>Carregando a frequência...</LoadingText>;
    if (classrooms.isLoadingError || frequency.isLoadingError)
        return (
            <ErrorCard
                message={SIGAA_DOWN_MESSAGE}
                onRetry={() => {
                    void classrooms.refetch();
                    void frequency.refetch();
                }}
            />
        );
    if (!classroom || !frequency.data)
        return <p className="text-sm text-muted-foreground">Turma não encontrada.</p>;

    return (
        <div className="flex flex-col gap-4">
            <ClassroomSummary classroom={classroom} />
            {frequency.isError && <StaleDataNotice subject="a frequência" />}
            <AbsenceReportView
                data={withMarks(frequency.data, marks)}
                workload={classroom.subject.hours}
                onMark={(lessons, status) =>
                    mark(
                        lessons.map((lesson) => lesson.id),
                        status
                    )
                }
            />
        </div>
    );
}
