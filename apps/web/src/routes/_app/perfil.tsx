import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, Navigate, createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { Calculator, GitFork, GraduationCap, LogOut, ShieldCheck } from 'lucide-react';

import { ErrorState } from '#/components/ErrorState';
import { GitHubLink } from '#/components/GitHubLink';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { InstitutionalEvaluation } from '#/components/InstitutionalEvaluation';
import { ListCard } from '#/components/ListCard';
import { BackupSetting } from '#/components/profile/BackupSetting';
import { DocumentDownloads } from '#/components/profile/DocumentDownloads';
import { DpoPreliminarySetting } from '#/components/profile/DpoPreliminarySetting';
import { EditProfile } from '#/components/profile/EditProfile';
import { InstallPromptCard } from '#/components/profile/InstallPromptCard';
import { LayoutModeSetting } from '#/components/profile/LayoutModeSetting';
import { LinkSetting } from '#/components/profile/LinkSetting';
import {
    AcademicPerformance,
    ProfileIdentity,
    ProfileSection,
    ProgressSection
} from '#/components/profile/ProfileOverview';
import { RecapSetting } from '#/components/profile/RecapSetting';
import { ScaleSetting } from '#/components/profile/ScaleSetting';
import { ShareStatisticsSetting } from '#/components/profile/ShareStatisticsSetting';
import { StatisticsSourceSetting } from '#/components/profile/StatisticsSourceSetting';
import { ThemeSetting } from '#/components/profile/ThemeSetting';
import { WhatsNewLink } from '#/components/profile/WhatsNewLink';
import { WrappedSetting } from '#/components/profile/WrappedSetting';
import { ThemeToggle } from '#/components/ThemeToggle';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger
} from '#/components/ui/alert-dialog';
import { Button, buttonVariants } from '#/components/ui/button';
import { localProfile } from '#/lib/local-profile';
import { useOnline } from '#/lib/online';
import { cn } from '#/lib/shadcn';
import { appConfigQueryOptions, menuVisible } from '#/queries/app-config';
import { useLogout } from '#/queries/auth';
import { classroomsQueryOptions } from '#/queries/classrooms';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';
import { useUserSettings } from '#/queries/settings';

export const Route = createFileRoute('/_app/perfil')({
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

    // sessão encerrada por um 401 em qualquer query ou mutation
    if (!user) return <Navigate to="/login" replace />;

    return (
        <>
            <ProfileIdentity
                user={localProfile(user, settings.profile)}
                displayName={settings.displayName}
            />
            <div className="my-4 flex flex-col gap-4">
                <InstallPromptCard />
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
                    courseId={user.course?.id}
                    registration={user.registration}
                />
                <InstallPromptCard late />
            </div>
        </>
    );
}

function AccountSection({
    user,
    displayName,
    courseId,
    registration
}: {
    user: import('#/queries/me').UserProfile;
    displayName?: string | null;
    courseId?: number;
    registration: string;
}) {
    return (
        <ProfileSection title="Conta">
            <ListCard>
                <div className="-mx-3">
                    <EditProfile user={user} displayName={displayName} />
                </div>
                {courseId != null && (
                    <div className="-mx-3">
                        <Link
                            to="/cursos/$id"
                            params={{ id: courseId }}
                            className={cn(
                                buttonVariants({ variant: 'ghost' }),
                                'h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-2.5'
                            )}
                        >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <GitFork className="size-4" aria-hidden="true" />
                            </span>
                            <span className="flex-1 text-left">Visualizar fluxo acadêmico</span>
                        </Link>
                    </div>
                )}
                <DocumentDownloads />
                <WrappedSetting />
                <RecapSetting />
                <DpoPreliminarySetting />
                <ShareStatisticsSetting />
                <StatisticsSourceSetting />
                <ThemeSetting />
                <LayoutModeSetting />
                <ScaleSetting />
                <BackupSetting registration={registration} />
                <div className="-mx-3">
                    <Link
                        to="/perfil/dados"
                        className={cn(
                            buttonVariants({ variant: 'ghost' }),
                            'h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-2.5'
                        )}
                    >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <ShieldCheck className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 text-left">
                            <span className="block">Uso de dados</span>
                            <span className="block truncate text-xs text-muted-foreground">
                                O que fica no aparelho, o que vai para a nuvem
                            </span>
                        </span>
                    </Link>
                </div>
                <WhatsNewLink />
                <LinkSetting />
                <LogoutButton />
            </ListCard>
        </ProfileSection>
    );
}

function LogoutButton() {
    const navigate = useNavigate();
    const { data: config } = useQuery(appConfigQueryOptions);
    const logout = useLogout(
        () => void navigate({ to: config?.entry?.anonymous_page ?? '/mais', replace: true })
    );
    const online = useOnline();

    return (
        <AlertDialog>
            <AlertDialogTrigger
                disabled={!online}
                render={
                    <Button
                        variant="ghost"
                        className="-mx-3 h-auto min-h-12 max-w-none justify-start gap-3 rounded-none px-3 py-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    />
                }
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-destructive/10">
                    <LogOut className="size-4" />
                </span>
                <span className="flex-1 text-left">Desconectar</span>
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
                <AlertDialogHeader>
                    <AlertDialogTitle>Desconectar?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Sua sessão e o cache acadêmico serão apagados. Configurações, calendário e
                        grades continuam protegidos neste navegador até vencer o prazo de
                        Armazenamento, e as chaves de autoria, até você apagá-las.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        disabled={logout.isPending}
                        onClick={() => logout.mutate({})}
                    >
                        {logout.isPending ? 'Saindo...' : 'Sair'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
