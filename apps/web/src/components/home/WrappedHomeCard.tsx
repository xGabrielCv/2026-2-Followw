import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { WrappedCard } from '#/components/home/WrappedCard';
import { WrappedPreload } from '#/components/wrapped/WrappedPreload';
import { configuredPeriod, countsInWrapped } from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

/** Espera a Início assentar antes de baixar o código e preparar o Wrapped, para não disputar a vez com a navegação. */
const PRELOAD_DELAY_MS = 5000;

/**
 * Cartão da Início: só aparece com o Wrapped ligado no painel e com turma no período. Alguns
 * segundos depois de a Início assentar, o código da tela baixa e o Wrapped é preparado em segundo
 * plano; se a pessoa tocar no cartão antes de terminar, a tela abre mostrando o andamento. O
 * resultado fica salvo no aparelho: nas próximas vezes só há uma verificação leve das turmas.
 */
export function WrappedHomeCard() {
    const { wrappedPreload, wrappedPeriod } = useAppConfig();
    const inWindow = useWrappedOpen();
    const period = configuredPeriod(wrappedPeriod);
    // todas as turmas, não só as "atuais": depois do fim das aulas o SIGAA deixa de listar o
    // semestre como atual e o cartão sumia justamente quando o Wrapped abre
    const { data: classrooms } = useQuery({ ...allClassroomsQueryOptions, enabled: inWindow });
    const [warm, setWarm] = useState(false);
    const hasClasses = classrooms?.some(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    const router = useRouter();
    const visible = inWindow && Boolean(hasClasses);
    useEffect(() => {
        if (!visible) return undefined;
        const timer = window.setTimeout(() => {
            void router.preloadRoute({ to: '/wrapped' }).catch(() => {});
            if (wrappedPreload) setWarm(true);
        }, PRELOAD_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [router, visible, wrappedPreload]);
    if (!visible) return null;
    const heat = () => {
        if (wrappedPreload) setWarm(true);
    };
    return (
        <div onPointerEnter={heat} onFocusCapture={heat} onTouchStart={heat}>
            <WrappedCard year={period.year} />
            {warm && <WrappedPreload period={period} />}
        </div>
    );
}
