import { useLocation, useMatches } from '@tanstack/react-router';
import { createElement } from 'react';

import { BottomNavigation } from '#/components/BottomNavigation';
import { DoneNotices } from '#/components/DoneNotices';
import { HeaderBar } from '#/components/HeaderBar';
import { HeldSubmissionDialog } from '#/components/HeldSubmissionDialog';
import { LocalStorageWarning } from '#/components/LocalStorageWarning';
import { OfflineBanner } from '#/components/OfflineBanner';
import { PageStateProvider } from '#/components/PageState';
import { PersonalDataDialog } from '#/components/PersonalDataDialog';
import { SystemNoticeBanner } from '#/components/SystemNoticeBanner';
import { Toaster } from '#/components/ui/toast';
import { cn } from '#/lib/shadcn';

declare module '@tanstack/react-router' {
    interface StaticDataRouteOption {
        // header da página; sem ele, só o logo
        header?: React.FC;
        presentation?: 'fullscreen';
        // no desktop, a página ocupa mais largura para dividir o conteúdo em colunas
        wide?: boolean;
    }
}

interface AppLayoutProps {
    children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
    const header =
        useMatches({ select: (matches) => matches.at(-1)?.staticData.header }) ?? HeaderBar;
    const pathname = useLocation({ select: (location) => location.pathname });
    const wide = useMatches({ select: (matches) => Boolean(matches.at(-1)?.staticData.wide) });

    const fullscreen = useMatches({
        select: (matches) => matches.at(-1)?.staticData.presentation === 'fullscreen'
    });
    if (fullscreen)
        return (
            // no mobile a página rola; no desktop, só o conteúdo
            <div className="flex min-h-dvh flex-col bg-background text-foreground desk:h-dvh desk:overflow-hidden">
                <div className="mx-auto w-full px-4 forced-mobile:max-w-md">
                    <OfflineBanner />
                    <SystemNoticeBanner />
                    <LocalStorageWarning />
                </div>
                <main className="mx-auto flex w-full flex-1 flex-col desk:min-h-0 forced-mobile:max-w-md">
                    {children}
                </main>
                <Toaster />
                <DoneNotices />
                <HeldSubmissionDialog />
                <PersonalDataDialog />
            </div>
        );

    return (
        <div className="app-page flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground">
            <div
                className={cn(
                    'mx-auto w-full max-w-2xl px-4 forced-mobile:max-w-md',
                    wide && 'desk:max-w-6xl desk:px-8'
                )}
            >
                <PageStateProvider page={pathname}>
                    {createElement(header)}
                    <OfflineBanner />
                    <SystemNoticeBanner />
                    <LocalStorageWarning />
                    <main className="flex-1 pb-(--app-bottom-space)">{children}</main>
                </PageStateProvider>
                <BottomNavigation />
                <Toaster />
                <DoneNotices />
                <HeldSubmissionDialog />
                <PersonalDataDialog />
            </div>
        </div>
    );
};
