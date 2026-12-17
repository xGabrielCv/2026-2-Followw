import { Outlet, createFileRoute, useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';

import { AppLayout } from '#/components/AppLayout';
import { resetGraduationNoticeVisit } from '#/components/graduation/GraduationNotice';
import { SemesterAlertPrompt } from '#/components/profile/SemesterAlertPrompt';
import { UpdatePopupHost } from '#/components/UpdatePopupHost';
import { BackgroundSync } from '#/integrations/prefetch/BackgroundSync';
import { ContentSync } from '#/integrations/prefetch/ContentSync';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

function AppShell() {
    const pathname = useRouterState({ select: (state) => state.location.pathname });
    useEffect(() => {
        if (!pathname.startsWith('/formatura')) resetGraduationNoticeVisit();
    }, [pathname]);
    return (
        <AppLayout>
            <Outlet />
            <SemesterAlertPrompt />
            <UpdatePopupHost />
            <BackgroundSync />
            <ContentSync />
        </AppLayout>
    );
}

export const Route = createFileRoute('/_app')({
    loader: async ({ context: { queryClient } }) => {
        await loadQuery(queryClient, meQueryOptions);
    },
    component: AppShell
});
