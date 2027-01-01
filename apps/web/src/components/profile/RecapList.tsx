import { Link, type LinkProps } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

import { LoadingText } from '#/components/LoadingText';
import { Badge } from '#/components/ui/badge';

interface Entry {
    key: string;
    title: string;
    /** aberto agora */
    current: boolean;
    link: Pick<LinkProps, 'to' | 'search'>;
}

/** Os períodos de uma retrospectiva, do mais novo ao mais antigo. */
export function RecapList({
    label,
    entries,
    loading,
    failed,
    empty
}: {
    label: string;
    entries: readonly Entry[];
    loading: boolean;
    failed: boolean;
    empty: string;
}) {
    return (
        <>
            {entries.length > 0 && (
                <ul
                    aria-label={label}
                    className="flex max-h-56 flex-col divide-y divide-border overflow-y-auto rounded-xl border border-border"
                >
                    {entries.map((entry) => (
                        <li key={entry.key}>
                            <Link
                                {...entry.link}
                                className="flex min-h-11 items-center gap-2 px-3 py-2 text-sm hover:bg-muted/60 focus-visible:focus-ring"
                            >
                                <span className="min-w-0 flex-1">{entry.title}</span>
                                {entry.current && <Badge variant="secondary">Aberto agora</Badge>}
                                <ChevronRight
                                    className="size-4 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                />
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
            {loading && (
                <LoadingText className="text-xs text-muted-foreground">
                    Carregando as suas turmas...
                </LoadingText>
            )}
            {failed && entries.length === 0 && (
                <p role="alert" className="text-xs text-destructive">
                    Não foi possível carregar as suas turmas. Feche e abra de novo para tentar.
                </p>
            )}
            {!loading && !failed && entries.length === 0 && (
                <p className="text-xs text-muted-foreground">{empty}</p>
            )}
        </>
    );
}
