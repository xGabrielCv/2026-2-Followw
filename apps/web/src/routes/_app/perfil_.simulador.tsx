import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useHydrated, Navigate, createFileRoute, redirect } from '@tanstack/react-router';
import { useQueryState } from 'nuqs';
import { createStandardSchemaV1, parseAsStringLiteral } from 'nuqs/server';

import type { UserProfile } from '#/queries/me';

import { ErrorCard, ErrorState, StaleDataNotice } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { AcademicSimulator } from '#/components/profile/AcademicSimulator';
import { IntegralizationSimulator } from '#/components/profile/IntegralizationSimulator';
import { currentRegularSemester } from '#/lib/offer';
import { nowInBrasilia } from '#/lib/schedule';
import { useAppConfig } from '#/queries/app-config';
import { appConfigQueryOptions, menuVisible } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { loadPersonal, loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

const simulatorSearchParsers = {
    view: parseAsStringLiteral(['indexes', 'integralization']).withDefault('indexes')
};
const title = 'Simular IRA, MP e integralização';

export const Route = createFileRoute('/_app/perfil_/simulador')({
    validateSearch: createStandardSchemaV1(simulatorSearchParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: `${title} | Followw` }] }),
    loader: async ({ context: { queryClient } }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        if (!user) throw redirect({ to: '/login' });
        if (user.level !== 'Graduação') throw redirect({ to: '/perfil' });
        await loadPersonal(queryClient, allClassroomsQueryOptions);
    },
    staticData: {
        header: () => <BackHeader to="/perfil" title={title} />
    },
    errorComponent: ErrorState,
    component: SimulatorPage
});

function SimulatorPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { data: config } = useQuery(appConfigQueryOptions);
    if (!user) return <Navigate to="/login" replace />;
    if (user.level !== 'Graduação' || !menuVisible(config, 'simulador_ira')) {
        return <Navigate to="/perfil" replace />;
    }
    return <SimulatorData user={user} />;
}

function SimulatorData({ user }: { user: UserProfile }) {
    const { calendar } = useAppConfig();
    const [view, setView] = useQueryState(
        'view',
        parseAsStringLiteral(['indexes', 'integralization']).withDefault('indexes')
    );
    const classrooms = useQuery(allClassroomsQueryOptions);
    const hydrated = useHydrated();
    if (classrooms.isLoadingError) {
        return (
            <ErrorCard
                message="Não foi possível carregar suas disciplinas."
                onRetry={() => classrooms.refetch()}
            />
        );
    }
    if (!hydrated || classrooms.isPending)
        return <LoadingText>Carregando disciplinas...</LoadingText>;

    const current =
        classrooms.data.find((classroom) => classroom.current)?.semester ??
        currentRegularSemester(nowInBrasilia().date, calendar);
    return (
        <>
            {classrooms.isError && <StaleDataNotice subject="as disciplinas" />}
            {view === 'integralization' ? (
                <IntegralizationSimulator
                    key={`${user.registration}:${current}`}
                    user={user}
                    classrooms={classrooms.data}
                    semester={current}
                    onBack={() => void setView('indexes')}
                />
            ) : (
                <AcademicSimulator
                    onIntegralization={() => void setView('integralization')}
                    classrooms={classrooms.data}
                    entry={user.entry_semester}
                    current={current}
                    curriculum={
                        user.curriculum_subject_codes?.length
                            ? new Set(user.curriculum_subject_codes)
                            : null
                    }
                />
            )}
        </>
    );
}
