import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { FrequencySummary } from '#/components/classroom/FrequencyContent';
import { ErrorCard, SIGAA_DOWN_MESSAGE, StaleDataNotice } from '#/components/ErrorState';
import { late, MissingPart } from '#/components/late';
import { LoadingText } from '#/components/LoadingText';
import { Card, CardContent } from '#/components/ui/card';
import { withMarks } from '#/lib/lesson-marks';
import {
    classroomFrequencyQueryOptions,
    classroomStatisticsQueryOptions,
    useLessonMarks
} from '#/queries/classrooms';

const StatisticsChart = late(
    () => import('#/components/StatisticsChart').then((module) => module.StatisticsChart),
    MissingPart
);

export function ClassroomStatistics({ id }: { id: string }) {
    const statistics = useQuery(classroomStatisticsQueryOptions(id));
    const frequency = useQuery(classroomFrequencyQueryOptions(id));
    const { marks } = useLessonMarks(id);

    return (
        <div className="flex flex-col gap-4">
            <StatisticsSection
                title="Resultados da turma"
                subject="as estatísticas"
                query={statistics}
            >
                {(shares) => (
                    <Card size="sm">
                        <CardContent>
                            {shares.some((share) => share.percentage > 0) ? (
                                <Suspense
                                    fallback={<LoadingText>Carregando gráfico...</LoadingText>}
                                >
                                    <StatisticsChart
                                        data={shares}
                                        label="Situação dos discentes desta turma"
                                    />
                                </Suspense>
                            ) : (
                                <p className="text-center text-sm text-muted-foreground">
                                    Resultados desta turma indisponíveis
                                </p>
                            )}
                        </CardContent>
                    </Card>
                )}
            </StatisticsSection>
            <StatisticsSection title="Sua frequência" subject="a frequência" query={frequency}>
                {(data) => <FrequencySummary data={withMarks(data, marks)} />}
            </StatisticsSection>
        </div>
    );
}

function StatisticsSection<T>({
    title,
    subject,
    query,
    children
}: {
    title: string;
    subject: string;
    query: UseQueryResult<T, unknown>;
    children: (data: T) => React.ReactNode;
}) {
    return (
        <section>
            <h3 className="mb-2 px-1 text-sm font-semibold">{title}</h3>
            {query.isPending ? (
                <Card size="sm">
                    <CardContent>
                        <LoadingText>Carregando {subject}…</LoadingText>
                    </CardContent>
                </Card>
            ) : query.isLoadingError ? (
                <ErrorCard message={SIGAA_DOWN_MESSAGE} onRetry={() => query.refetch()} />
            ) : (
                <>
                    {query.isError && <StaleDataNotice subject={subject} className="mb-2" />}
                    {children(query.data)}
                </>
            )}
        </section>
    );
}
