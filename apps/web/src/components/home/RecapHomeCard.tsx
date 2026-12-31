import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';

import { HomeCardSpace } from '#/components/home/HomeCardPlaceholder';
import { useCardTransition } from '#/components/wrapped/card-transition';
import { WrappedCoverPattern } from '#/components/wrapped/WrappedCoverPattern';
import { popupSlot } from '#/lib/popup-slot';
import { monthLabel } from '#/lib/recap/build';
import { useRecap, useWarmAttendance } from '#/lib/recap/use-recap';
import { useAppConfig } from '#/queries/app-config';

/** Cartão da Início, no lugar do Wrapped: só dentro da janela do painel e com aula no mês. */
export function RecapHomeCard() {
    const { recapConfig } = useAppConfig();
    const { recap, loading, classroomIds } = useRecap(recapConfig?.home_card !== false);
    useWarmAttendance(recap ? classroomIds : []);
    const transition = useCardTransition('open');
    if (!recap) return loading ? <HomeCardSpace /> : null;
    const [month = ''] = monthLabel(recap.month).split(' ');
    const title = recapConfig?.title || `Seu recap de ${month.toLowerCase()} chegou.`;
    return (
        <Link
            to="/recap"
            viewTransition={transition}
            onClick={(event) => {
                if (popupSlot.recentlyBusy()) event.preventDefault();
            }}
            className="group @container relative isolate block overflow-hidden rounded-3xl bg-wrapped-purple text-white shadow-lg [--wrapped-pattern-color:white] focus-visible:focus-ring"
        >
            <WrappedCoverPattern word="RECAP" year={month.toUpperCase()} />
            <div className="flex flex-col gap-6 p-6 @xl:p-8">
                <div className="flex flex-col gap-3">
                    <h2 className="max-w-xl text-3xl leading-none font-black tracking-tighter text-balance @xl:text-5xl">
                        {title}
                    </h2>
                    <p className="max-w-md text-base text-white/95 @xl:text-lg">
                        {recapConfig?.message || 'O seu mês em aula, em poucas cartas'}
                    </p>
                </div>
                <span className="relative -rotate-1 self-end drop-shadow-lg transition-transform group-hover:-translate-y-0.5 group-hover:rotate-0">
                    <span
                        aria-hidden
                        className="absolute -top-3 -left-4 z-10 h-5 w-16 -rotate-12 bg-wrapped-tape/85 wrapped-tape"
                    />
                    <span className="flex items-center gap-2 bg-white px-6 py-3 text-xl font-black tracking-tight text-wrapped-purple wrapped-torn">
                        Iniciar
                        <ArrowRight
                            aria-hidden
                            className="size-5 transition-transform group-hover:translate-x-1"
                        />
                    </span>
                </span>
            </div>
        </Link>
    );
}
