import { ChevronDown } from 'lucide-react';

import { cn } from '#/lib/shadcn';

interface DisclosureProps extends Omit<React.ComponentProps<'details'>, 'summary'> {
    summary: React.ReactNode;
    summaryClassName?: string;
}

/** Bloco que abre e fecha, com a seta à direita como nos outros menus do app. */
export function Disclosure({
    summary,
    summaryClassName,
    className,
    children,
    ...props
}: DisclosureProps) {
    return (
        <details
            className={cn(
                'group/disclosure rounded-2xl bg-card p-3 text-sm ring-1 ring-foreground/8',
                className
            )}
            {...props}
        >
            <summary
                className={cn(
                    'flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden',
                    summaryClassName
                )}
            >
                <span className="min-w-0 flex-1">{summary}</span>
                <ChevronDown
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-open/disclosure:rotate-180"
                    aria-hidden="true"
                />
            </summary>
            {children}
        </details>
    );
}
