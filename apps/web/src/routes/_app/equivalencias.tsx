import { createFileRoute } from '@tanstack/react-router';

import { EquivalenceStandalone } from '#/components/equivalences/EquivalenceMapView';
import { ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';

export const Route = createFileRoute('/_app/equivalencias')({
    head: () => ({ meta: [{ title: 'Mapa de equivalências | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Mapa de equivalências" /> },
    errorComponent: ErrorState,
    component: EquivalencePage
});

function EquivalencePage() {
    return (
        <div className="flex flex-col gap-3 pb-8">
            <div className="px-1">
                <h1 className="text-xl font-semibold tracking-tight">Mapa de equivalências</h1>
                <p className="text-sm text-muted-foreground">
                    O que o seu histórico vale em outras matérias e em outros cursos.
                </p>
            </div>
            <EquivalenceStandalone />
        </div>
    );
}
