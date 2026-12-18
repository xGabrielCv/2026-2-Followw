import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { WrappedCard } from '#/components/home/WrappedCard';
import { WrappedPreload } from '#/components/wrapped/WrappedPreload';
import { configuredPeriod, countsInWrapped } from '#/lib/wrapped/model';
import { useAppConfig } from '#/queries/app-config';
import { classroomsQueryOptions } from '#/queries/classrooms';

/**
 * Cartão da Início: só aparece com o Wrapped ligado no painel e com turma no período. A leitura
 * pesada começa quando a pessoa chega perto do cartão, não a cada visita à Início. Usa só a lista
 * de turmas que a Início já carrega: não puxa o histórico inteiro ao abrir o app.
 */
export function WrappedHomeCard() {
    const { wrapped, wrappedPeriod } = useAppConfig();
    const period = configuredPeriod(wrappedPeriod);
    const { data: classrooms } = useQuery({ ...classroomsQueryOptions, enabled: wrapped });
    const [warm, setWarm] = useState(false);
    const hasClasses = classrooms?.some(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    if (!wrapped || !hasClasses) return null;
    const heat = () => setWarm(true);
    return (
        <div onPointerEnter={heat} onFocusCapture={heat} onTouchStart={heat}>
            <WrappedCard year={period.year} />
            {warm && <WrappedPreload period={period} />}
        </div>
    );
}
