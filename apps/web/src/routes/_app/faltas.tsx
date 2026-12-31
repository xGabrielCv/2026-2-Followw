import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { CalendarX2 } from 'lucide-react';
import { useState } from 'react';

import { TrancamentoSection } from '#/components/absences/TrancamentoSection';
import { CachedAbsenceBadge } from '#/components/classroom/AbsenceAlert';
import { ErrorCard, ErrorState, sigaaFailure } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { ListCard } from '#/components/ListCard';
import { LoadingText } from '#/components/LoadingText';
import { TabFilter } from '#/components/TabFilter';
import { describeSchedule } from '#/lib/schedule';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { loadPersonal, loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/faltas')({
    head: () => ({ meta: [{ title: 'Simulador de faltas e trancamento | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Faltas e trancamento" /> },
    loader: async ({ context: { queryClient } }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        if (user) await loadPersonal(queryClient, allClassroomsQueryOptions).catch(() => undefined);
    },
    errorComponent: ErrorState,
    component: AbsencesPage
});

function AbsencesPage() {
    const hydrated = useHydrated();
    const [tab, setTab] = useState<'faltas' | 'trancamento'>('faltas');
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: Boolean(user) });
    if (!user) return <LoginPromptCard />;
    if (!hydrated || classrooms.isPending)
        return <LoadingText>Carregando suas turmas...</LoadingText>;
    if (classrooms.isLoadingError)
        return (
            <ErrorCard
                message={sigaaFailure(classrooms.error)}
                onRetry={() => classrooms.refetch()}
            />
        );
    const current = classrooms.data?.filter((item) => item.current) ?? [];

    return (
        <div className="flex flex-col gap-3">
            <TabFilter
                label="Simulador"
                value={tab}
                options={['faltas', 'trancamento'] as const}
                labels={{ faltas: 'Faltas', trancamento: 'Trancamento' }}
                onChange={setTab}
            />
            {tab === 'trancamento' ? (
                <TrancamentoSection classrooms={classrooms.data ?? []} user={user} />
            ) : (
                <>
                    <p className="px-1 text-sm text-muted-foreground">
                        Escolha a turma para ver quantas faltas ainda cabem, marcar as que já
                        aconteceram e simular o que acontece se faltar mais.
                    </p>
                    {current.length === 0 ? (
                        <p className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                            <CalendarX2 className="size-4" aria-hidden="true" />
                            Você não tem turmas no semestre atual.
                        </p>
                    ) : (
                        <ListCard>
                            {current.map((item) => (
                                <Link
                                    key={item.id}
                                    to="/faltas/$id"
                                    params={{ id: item.id }}
                                    className="flex items-center justify-between gap-3 rounded-sm py-3 outline-none focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-medium">
                                            {item.subject.name}
                                        </span>
                                        <span className="block text-xs text-muted-foreground">
                                            {item.subject.code} · Turma {item.number}
                                            {describeSchedule(item.schedule)
                                                ? ` · ${describeSchedule(item.schedule)}`
                                                : ''}
                                        </span>
                                    </span>
                                    <CachedAbsenceBadge id={item.id} />
                                </Link>
                            ))}
                        </ListCard>
                    )}
                </>
            )}
        </div>
    );
}
