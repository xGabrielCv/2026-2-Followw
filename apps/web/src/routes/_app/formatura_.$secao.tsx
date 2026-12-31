import { createFileRoute, notFound, rootRouteId } from '@tanstack/react-router';

import { ErrorState } from '#/components/ErrorState';
import { GraduationSection } from '#/components/graduation/GraduationSection';
import { BackHeader } from '#/components/HeaderBar';
import { findGraduationPage } from '#/lib/graduation-pages';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/formatura_/$secao')({
    params: {
        parse: ({ secao }) => {
            if (!findGraduationPage(secao)) throw notFound({ routeId: rootRouteId });
            return { secao };
        }
    },
    head: ({ params }) => ({
        meta: [{ title: `${findGraduationPage(params.secao)?.title ?? 'Formatura'} | Followw` }]
    }),
    staticData: { header: () => <BackHeader to="/formatura" title="Planejamento de formatura" /> },
    loader: ({ context }) => loadQuery(context.queryClient, meQueryOptions),
    errorComponent: ErrorState,
    component: GraduationPage
});

function GraduationPage() {
    const { secao } = Route.useParams();
    return <GraduationSection secao={secao} />;
}
