import type { LucideIcon } from 'lucide-react';

import { cn } from '#/lib/shadcn';

/** Os atalhos do topo do fluxo, lado a lado e do mesmo tamanho. */
export const tileRow = 'grid auto-cols-fr grid-flow-col gap-2';

const tones = {
    green: {
        box: 'border-success/25 bg-success/5 hover:border-success/50',
        icon: 'bg-success/15 text-success'
    },
    blue: {
        box: 'border-info/25 bg-info/5 hover:border-info/50',
        icon: 'bg-info/15 text-info'
    },
    violet: {
        box: 'border-violet-500/25 bg-violet-500/5 hover:border-violet-500/50',
        icon: 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
    },
    amber: {
        box: 'border-amber-500/25 bg-amber-500/5 hover:border-amber-500/50',
        icon: 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
    },
    pink: {
        box: 'border-pink-500/25 bg-pink-500/5 hover:border-pink-500/50',
        icon: 'bg-pink-500/15 text-pink-700 dark:text-pink-300'
    },
    cyan: {
        box: 'border-cyan-500/25 bg-cyan-500/5 hover:border-cyan-500/50',
        icon: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
    }
};

export type TileTone = keyof typeof tones;

export const tileClass = (tone: TileTone) =>
    cn(
        'flex min-w-0 flex-col items-center gap-1.5 rounded-xl border px-2 py-2 text-center',
        'transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'focus-within:ring-2 focus-within:ring-ring disabled:opacity-60',
        'sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left',
        tones[tone].box
    );

export function TileContent({
    tone,
    icon: Icon,
    title,
    detail
}: {
    tone: TileTone;
    icon: LucideIcon;
    title: string;
    detail: string;
}) {
    return (
        <>
            <span
                className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-lg',
                    tones[tone].icon
                )}
            >
                <Icon className="size-4" aria-hidden="true" />
            </span>
            {/* no celular, duas linhas de altura: os atalhos que chegam depois não esticam a fileira */}
            <span className="flex min-h-8 min-w-0 flex-1 flex-col justify-center sm:min-h-0">
                <span className="text-xs font-semibold text-foreground">{title}</span>
                {/* no celular não cabe: o título basta */}
                <span className="hidden truncate text-[11px] text-muted-foreground sm:block">
                    {detail}
                </span>
            </span>
        </>
    );
}
