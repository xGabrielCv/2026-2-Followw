import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';

import { ListCard } from '#/components/ListCard';
import { buttonVariants } from '#/components/ui/button';
import { institutionalEvaluationQueryOptions } from '#/queries/institutional-evaluation';

const portal = 'https://sigaa.unb.br/sigaa/verPortalDiscente.do';

export function InstitutionalEvaluation({ compact = false }: { compact?: boolean }) {
    const status = useQuery({
        ...institutionalEvaluationQueryOptions,
        enabled: typeof window !== 'undefined'
    });
    if (!status.isSuccess || status.fetchStatus !== 'idle' || !status.data?.available) return null;

    if (compact)
        return (
            <a
                href={portal}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                title="Selecione Avaliação Institucional no Portal Discente"
            >
                <ExternalLink aria-hidden="true" /> Avaliação institucional
                <span className="sr-only">Abrir SIGAA</span>
            </a>
        );
    return (
        <ListCard>
            <div className="flex flex-col gap-1 py-3 text-sm">
                <span className="font-medium">Avaliação institucional</span>
                <span className="text-xs text-muted-foreground">
                    Abra o Portal Discente e selecione Avaliação Institucional para responder.
                </span>
                <a
                    href={portal}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-2 self-start font-medium text-primary hover:underline"
                >
                    Abrir SIGAA <ExternalLink className="size-4" aria-hidden="true" />
                </a>
            </div>
        </ListCard>
    );
}
