import { useState, type ReactNode } from 'react';

import type { Requirements } from '#/queries/subjects';

import { Button } from '#/components/ui/button';
import { prerequisiteGroups, type DisplayRequirements } from '#/lib/subject-display';

export function Prerequisites({
    preferred,
    all,
    children
}: {
    preferred: Requirements;
    all: Requirements | null | undefined;
    children: (groups: DisplayRequirements) => ReactNode;
}) {
    const [expanded, setExpanded] = useState(false);
    const { requirements, hasOthers } = prerequisiteGroups(preferred, all, expanded);

    return (
        <div className="flex flex-col items-start gap-2">
            {children(requirements)}
            {hasOthers && (
                <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    aria-expanded={expanded}
                    onClick={() => setExpanded((current) => !current)}
                >
                    {expanded ? 'Mostrar menos opções' : 'Ver todas as opções do SIGAA'}
                </Button>
            )}
        </div>
    );
}
