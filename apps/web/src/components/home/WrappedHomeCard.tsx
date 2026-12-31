import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { HomeCardSpace } from '#/components/home/HomeCardPlaceholder';
import { WrappedCard } from '#/components/home/WrappedCard';
import { WrappedPreload } from '#/components/wrapped/WrappedPreload';
import { configuredPeriod, countsInWrapped } from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

/**
 * Cartão da Início: só aparece com o Wrapped ligado no painel e com turma no período. O preparo
 * principal dos dados já roda globalmente em segundo plano (BackgroundSync) assim que o aluno abre
 * e faz login; passar o mouse ou tocar no cartão também garante o aquecimento imediato.
 */
export function WrappedHomeCard() {
    const { wrappedPreload, wrappedPeriod } = useAppConfig();
    const inWindow = useWrappedOpen();
    const period = configuredPeriod(wrappedPeriod);
    // todas as turmas, não só as "atuais": depois do fim das aulas o SIGAA deixa de listar o
    // semestre como atual e o cartão sumia justamente quando o Wrapped abre
    const { data: classrooms, isLoading } = useQuery({
        ...allClassroomsQueryOptions,
        enabled: inWindow
    });
    const [warm, setWarm] = useState(false);
    const hasClasses = classrooms?.some(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    const router = useRouter();
    const visible = inWindow && Boolean(hasClasses);
    useEffect(() => {
        if (!visible) return;
        void router.preloadRoute({ to: '/wrapped' }).catch(() => {});
    }, [router, visible]);
    if (!visible) return isLoading ? <HomeCardSpace /> : null;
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
