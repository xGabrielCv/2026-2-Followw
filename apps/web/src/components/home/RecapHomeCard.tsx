import { Link } from '@tanstack/react-router';
import { ArrowRight, CalendarRange } from 'lucide-react';

import { monthLabel } from '#/lib/recap/build';
import { useRecap } from '#/lib/recap/use-recap';
import { useAppConfig } from '#/queries/app-config';

/** Cartão da Início, no lugar do Wrapped: só dentro da janela do painel e com aula no mês. */
export function RecapHomeCard() {
    const { recapConfig } = useAppConfig();
    const { recap } = useRecap(recapConfig?.home_card !== false);
    if (!recap) return null;
    return (
        <Link
            to="/recap"
            className="group focus-visible:focus-ring flex items-center gap-4 rounded-3xl bg-card p-5 shadow-lg ring-1 ring-border"
        >
            <CalendarRange aria-hidden className="size-10 shrink-0 text-primary" />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xl leading-tight font-black tracking-tight">
                    {recapConfig?.title || `Seu recap de ${monthLabel(recap.month)}`}
                </span>
                <span className="text-sm text-muted-foreground">
                    {recapConfig?.message || `${recap.days} dias de aula em um resumo rápido`}
                </span>
            </span>
            <ArrowRight
                aria-hidden
                className="size-5 shrink-0 transition-transform group-hover:translate-x-1"
            />
        </Link>
    );
}
