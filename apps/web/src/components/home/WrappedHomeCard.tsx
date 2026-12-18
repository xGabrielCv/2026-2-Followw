import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { WrappedCard } from '#/components/home/WrappedCard';
import { WrappedPreload } from '#/components/wrapped/WrappedPreload';
import { configuredPeriod, countsInWrapped } from '#/lib/wrapped/model';
import { useAppConfig } from '#/queries/app-config';
import { classroomsQueryOptions } from '#/queries/classrooms';

/** Espera a Início assentar antes de preparar o Wrapped, para não disputar a vez com a navegação. */
const WARM_DELAY_MS = 5000;

/**
 * Cartão da Início: só aparece com o Wrapped ligado no painel e com turma no período. A leitura
 * pesada começa quando a pessoa chega perto do cartão ou, sem esperar o toque, alguns segundos
 * depois de a Início assentar, em tempo ocioso: assim a primeira abertura já encontra o código e
 * os dados prontos. Usa só a lista de turmas que a Início já carrega.
 */
export function WrappedHomeCard() {
    const { wrapped, wrappedPeriod } = useAppConfig();
    const period = configuredPeriod(wrappedPeriod);
    const { data: classrooms } = useQuery({ ...classroomsQueryOptions, enabled: wrapped });
    const [warm, setWarm] = useState(false);
    const hasClasses = classrooms?.some(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    const router = useRouter();
    const visible = wrapped && Boolean(hasClasses);
    useEffect(() => {
        if (!visible) return;
        let idle: number | undefined;
        const timer = window.setTimeout(() => {
            void router.preloadRoute({ to: '/wrapped' }).catch(() => {});
            const start = () => setWarm(true);
            if ('requestIdleCallback' in window) idle = window.requestIdleCallback(start);
            else start();
        }, WARM_DELAY_MS);
        return () => {
            window.clearTimeout(timer);
            if (idle !== undefined) window.cancelIdleCallback(idle);
        };
    }, [router, visible]);
    if (!visible) return null;
    const heat = () => setWarm(true);
    return (
        <div onPointerEnter={heat} onFocusCapture={heat} onTouchStart={heat}>
            <WrappedCard year={period.year} />
            {warm && <WrappedPreload period={period} />}
        </div>
    );
}
