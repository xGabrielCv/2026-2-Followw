import { noop, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleHelp } from 'lucide-react';

import type { CatalogSubject } from '#/queries/subjects';

import { ErrorCard } from '#/components/ErrorState';
import { LoadingText } from '#/components/LoadingText';
import { TurmaSection } from '#/components/search/TurmaSection';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '#/components/ui/dialog';
import { titleCase } from '#/lib/profile';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import {
    classroomHistory,
    reasonLabel,
    recommendationsQueryOptions
} from '#/queries/recommendations';
import { refreshQuery } from '#/queries/refresh';
import { useCompletedSubjects } from '#/queries/settings';
import { withClassrooms } from '#/queries/subjects';

export function RecommendationReasons({ subject }: { subject: CatalogSubject }) {
    const reasons = subject.recommendation?.reasons ?? [];
    const replaces = subject.recommendation?.replaces;
    return (
        <ul aria-label="Critérios atendidos" className="flex flex-col gap-2 text-sm">
            {replaces && (
                <li>
                    Vale por {replaces.code} ({titleCase(replaces.name)}), da sua matriz, por
                    equivalência cadastrada no SIGAA.
                </li>
            )}
            {reasons.map((reason) => (
                <li key={reason.code} className="flex items-center gap-2">
                    <Badge className="size-5 rounded-full bg-primary/10 p-0 text-primary">
                        <Check aria-hidden="true" />
                    </Badge>
                    <span>{reasonLabel(reason)}</span>
                </li>
            ))}
            {reasons.length === 0 && (
                <li>Atende aos critérios para cursar, sem bônus de prioridade.</li>
            )}
        </ul>
    );
}

function WhyDialog(subject: CatalogSubject) {
    return (
        <div className="flex flex-col gap-3 border-t p-3">
            <Dialog>
                <DialogTrigger render={<Button variant="ghost" size="sm" className="self-start" />}>
                    <CircleHelp aria-hidden="true" />
                    Por que esta matéria?
                </DialogTrigger>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Por que esta matéria?</DialogTitle>
                        <DialogDescription>{subject.name}</DialogDescription>
                    </DialogHeader>
                    <RecommendationReasons subject={subject} />
                </DialogContent>
            </Dialog>
        </div>
    );
}

export function RecommendationsSection({
    currentPeriod,
    taken,
    semester
}: {
    currentPeriod?: number | null;
    taken?: Set<string> | null;
    semester?: string;
}) {
    const client = useQueryClient();
    const { codes } = useCompletedSubjects();
    // o histórico vem das turmas salvas no navegador; sem elas, espera a lista chegar
    const classrooms = useQuery(allClassroomsQueryOptions);
    const options = recommendationsQueryOptions(
        [...codes],
        classroomHistory(classrooms.data),
        semester
    );
    const query = useQuery({
        ...options,
        enabled: classrooms.data !== undefined || classrooms.isError
    });
    const refresh = () => void refreshQuery(client, options).catch(noop);
    const subjects = query.data && withClassrooms(query.data);
    return (
        <section
            aria-label="Matérias recomendadas"
            className="flex flex-col gap-3"
            aria-busy={query.isFetching}
        >
            {query.isPending ? (
                <LoadingText className="justify-center">Buscando recomendações...</LoadingText>
            ) : query.isLoadingError ? (
                <ErrorCard
                    message="Não foi possível carregar suas recomendações."
                    onRetry={refresh}
                />
            ) : subjects ? (
                <>
                    {query.isError && (
                        <ErrorCard
                            message="Não foi possível atualizar suas recomendações. Exibindo a última consulta."
                            onRetry={refresh}
                        />
                    )}
                    {subjects.length === 0 ? (
                        <p className="rounded-2xl border bg-card p-4 text-sm">
                            {semester
                                ? `Nenhuma matéria de ${semester} foi recomendada para você.`
                                : 'Nenhuma matéria da oferta atual foi recomendada para você.'}
                        </p>
                    ) : (
                        <TurmaSection
                            subjects={subjects}
                            currentPeriod={currentPeriod}
                            taken={taken}
                            footer={WhyDialog}
                        />
                    )}
                </>
            ) : null}
        </section>
    );
}
