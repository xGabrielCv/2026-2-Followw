import { createFileRoute } from '@tanstack/react-router';

import { BackHeader } from '#/components/HeaderBar';
import { MuralPage } from '#/components/mural/MuralPage';
import { appConfigQueryOptions } from '#/queries/app-config';
import { loadQuery } from '#/queries/load';

export const Route = createFileRoute('/_app/mural-unb')({
    head: () => ({ meta: [{ title: 'Mural UnB | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Mural UnB" /> },
    loader: ({ context }) =>
        loadQuery(context.queryClient, appConfigQueryOptions).catch(() => undefined),
    component: MuralPage
});
