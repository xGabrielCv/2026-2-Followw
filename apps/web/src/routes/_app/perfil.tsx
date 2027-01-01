import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, Navigate, createFileRoute, redirect } from '@tanstack/react-router';
import { Calculator, GraduationCap } from 'lucide-react';

import { ErrorState } from '#/components/ErrorState';
import { GitHubLink } from '#/components/GitHubLink';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { InstitutionalEvaluation } from '#/components/InstitutionalEvaluation';
import { AccountSection } from '#/components/profile/AccountSection';
import { InstallPromptCard } from '#/components/profile/InstallPromptCard';
import {
    AcademicPerformance,
    ProfileIdentity,
    ProgressSection
} from '#/components/profile/ProfileOverview';
import { ThemeToggle } from '#/components/ThemeToggle';
import { buttonVariants } from '#/components/ui/button';
import { isAccountSlug, type AccountSlug } from '#/lib/account-menu';
import { localProfile } from '#/lib/local-profile';
import { appConfigQueryOptions, menuVisible, useAppConfigComing } from '#/queries/app-config';
import { classroomsQueryOptions } from '#/queries/classrooms';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { useUserSettings } from '#/queries/settings';

declare module '@tanstack/history' {
    interface HistoryState {
        /** A janela da Conta abriu a partir do próprio Perfil. */
        accountWindow?: boolean;
    }
}

export const Route = createFileRoute('/_app/perfil')({
    // `conta` é o grupo da Conta que está aberto
    validateSearch: (search: Record<string, unknown>): { conta?: AccountSlug } =>
        isAccountSlug(search.conta) ? { conta: search.conta } : {},
    head: () => ({ meta: [{ title: 'Perfil | Followw' }] }),
    loader: async ({ context }) => {
        const user = await loadQuery(context.queryClient, meQueryOptions);
        if (!user) throw redirect({ to: '/login' });
        return user;
    },
    staticData: {
        header: () => (
            <HeaderBar
                actions={
                    <>
                        <GitHubLink />
                        <ThemeToggle />
                    </>
                }
            >
                <HeaderTitle>Perfil</HeaderTitle>
            </HeaderBar>
        )
    },
    errorComponent: ErrorState,
    component: PerfilPage
});

function PerfilPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { data: config } = useQuery(appConfigQueryOptions);
    const classrooms = useQuery({ ...classroomsQueryOptions, enabled: Boolean(user) });
    const settings = useUserSettings();
    const { conta } = Route.useSearch();
    // só depois de saber o lugar: senão o convite apareceria num e pularia para o outro
    const waiting = useAppConfigComing();
    const installPlace = waiting ? undefined : (config?.install_card ?? 'top');

    // sessão encerrada por um 401 em qualquer query ou mutation
    if (!user) return <Navigate to="/login" replace />;

    return (
        <>
            <ProfileIdentity
                user={localProfile(user, settings.profile)}
                displayName={settings.displayName}
            />
            <div className="my-4 flex flex-col gap-4">
                <InstallPromptCard shown={installPlace === 'top'} />
                <AcademicPerformance
                    user={user}
                    action={
                        user.level === 'Graduação' && menuVisible(config, 'simulador_ira') ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                                <Link
                                    to="/perfil/simulador"
                                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                                >
                                    <Calculator aria-hidden="true" />
                                    Simular IRA e MP
                                </Link>
                                <Link
                                    to="/perfil/simulador"
                                    search={{ view: 'integralization' }}
                                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                                >
                                    <GraduationCap aria-hidden="true" />
                                    Simular integralização
                                </Link>
                            </div>
                        ) : undefined
                    }
                />
                <InstitutionalEvaluation />
                <ProgressSection user={user} classrooms={classrooms.data} />
                <AccountSection
                    user={localProfile(user, settings.profile)}
                    displayName={settings.displayName}
                    opened={conta}
                />
                <InstallPromptCard shown={installPlace === 'bottom'} />
            </div>
        </>
    );
}
