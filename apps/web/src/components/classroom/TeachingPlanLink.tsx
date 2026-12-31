import type { UseQueryResult } from '@tanstack/react-query';

import { Link } from '@tanstack/react-router';
import { BookOpen } from 'lucide-react';

import { cn } from '#/lib/shadcn';
import { stillComing } from '#/queries/load';

const ROW = 'flex min-h-11 items-center gap-3 py-3 text-sm font-semibold';

/**
 * Linha do cartão de atalhos da turma. Só vira atalho quando a turma tem plano, mas ocupa o lugar
 * desde o começo: o plano vem do SIGAA e pode demorar, e a linha empurraria as abas debaixo do dedo.
 */
export function TeachingPlanLink({
    id,
    plan
}: {
    id: string;
    plan: Pick<UseQueryResult, 'data' | 'isPending' | 'fetchStatus'>;
}) {
    if (!plan.data)
        return (
            <div className={ROW}>
                <BookOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                Plano de ensino
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                    {stillComing(plan)
                        ? 'Procurando...'
                        : plan.data === null
                          ? 'Sem plano no SIGAA'
                          : 'Não carregou'}
                </span>
            </div>
        );
    return (
        <Link
            to="/turmas/$id/plano-de-ensino"
            params={{ id }}
            className={cn(
                ROW,
                'rounded-lg transition-colors outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50'
            )}
        >
            <BookOpen aria-hidden className="size-4 shrink-0 text-primary" />
            Plano de ensino
        </Link>
    );
}
