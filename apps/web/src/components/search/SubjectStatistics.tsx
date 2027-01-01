import { useQuery } from '@tanstack/react-query';
import { Suspense, useState } from 'react';

import type { SubjectClassroom } from '#/queries/subjects';

import { late, MissingPart } from '#/components/late';
import { LoadingText } from '#/components/LoadingText';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { subjectStatisticsQueryOptions } from '#/queries/subject-statistics';

const StatisticsChart = late(
    () => import('#/components/StatisticsChart').then((module) => module.StatisticsChart),
    MissingPart
);

export function SubjectStatistics({
    code,
    classroom
}: {
    code: string;
    classroom: SubjectClassroom;
}) {
    const query = useQuery(subjectStatisticsQueryOptions(code, classroom));
    const [selected, setSelected] = useState('overall');
    const data = query.data;
    const options = data
        ? [
              ...(data.overall.classrooms > 0 ? ['overall'] : []),
              ...data.semesters.flatMap(({ semester }) => (semester ? [semester] : []))
          ]
        : [];
    const active = options.includes(selected) ? selected : options[0];
    const period =
        active === 'overall' ? data?.overall : data?.semesters.find((s) => s.semester === active);

    return (
        <section
            className="flex flex-col gap-3 rounded-xl border p-4"
            aria-label="Estatísticas anteriores"
        >
            <h3 className="text-sm font-semibold">Estatísticas anteriores</h3>
            {query.isPending ? (
                <LoadingText className="justify-center">Carregando estatísticas...</LoadingText>
            ) : null}
            {query.isError ? (
                <div className="flex flex-col items-start gap-2">
                    <p className="text-sm text-muted-foreground" role="alert">
                        Não foi possível carregar as estatísticas.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                        Tentar novamente
                    </Button>
                </div>
            ) : null}
            {data && !data.semesters.length ? (
                <p className="text-sm text-muted-foreground">
                    Não há estatísticas de semestres anteriores para esta matéria com os mesmos
                    docentes.
                </p>
            ) : null}
            {active ? (
                <>
                    <TabFilter
                        label="Período das estatísticas"
                        value={active}
                        options={options}
                        labels={{ overall: 'Média geral' }}
                        onChange={setSelected}
                    />
                    {period ? (
                        <Suspense fallback={<LoadingText>Carregando gráfico...</LoadingText>}>
                            <StatisticsChart
                                data={period.shares}
                                label={`Situação dos discentes · ${period.semester ?? 'Média geral'}`}
                                subtitle={
                                    period.classrooms > 1
                                        ? `Média de ${period.classrooms} turmas`
                                        : undefined
                                }
                            />
                        </Suspense>
                    ) : null}
                </>
            ) : null}
        </section>
    );
}
