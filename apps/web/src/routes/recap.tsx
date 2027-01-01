import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Navigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import type { Recap } from '#/lib/recap/build';

import { buildRecapStories } from '#/components/recap/stories';
import { WRAPPED_TRANSITION_MS, useCardTransition } from '#/components/wrapped/card-transition';
import { WrappedMotion } from '#/components/wrapped/WrappedMotion';
import { WrappedPlayer } from '#/components/wrapped/WrappedPlayer';
import { accountOption } from '#/lib/account-menu';
import { plural } from '#/lib/plural';
import { useRecap } from '#/lib/recap/use-recap';
import { useAppConfig } from '#/queries/app-config';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/recap')({
    ssr: false,
    validateSearch: (search: Record<string, unknown>): { exemplo?: boolean; mes?: string } => ({
        ...(search.exemplo ? { exemplo: true } : {}),
        ...(typeof search.mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.mes)
            ? { mes: search.mes }
            : {})
    }),
    head: () => ({ meta: [{ title: 'Recap do mês | Followw' }] }),
    component: RecapPage
});

/** Dados inventados, para ver o formato (e tirar print) sem expor ninguém. */
const SAMPLE: Recap = {
    month: '2026-10',
    subjects: [
        { name: 'Estruturas de Dados', hours: 16 },
        { name: 'Cálculo 2', hours: 15 },
        { name: 'Métodos de Desenvolvimento de Software', hours: 14 },
        { name: 'Física 1', hours: 13 }
    ],
    days: 19,
    hours: 58,
    busiestWeekday: 2,
    shifts: { morning: 22, afternoon: 36, night: 0 },
    holidays: ['Nossa Senhora Aparecida'],
    attendance: { percentage: 92, presences: 48, absences: 4 }
};

const DEFAULTS = {
    card_hours: true,
    card_subjects: true,
    card_rhythm: true,
    card_attendance: true,
    card_summary: true,
    allow_share: true,
    subjects_limit: 0
};

// só oferece pular a presença quando a espera já passou do normal
const SKIP_AFTER_MS = 2500;

function SkipAttendance({ onSkip }: { onSkip: () => void }) {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setVisible(true), SKIP_AFTER_MS);
        return () => clearTimeout(timer);
    }, []);
    if (!visible) return null;
    return (
        <button
            type="button"
            onClick={onSkip}
            className="rounded-full border border-white/60 px-5 py-2 font-bold focus-visible:focus-ring"
        >
            Ver agora, sem a presença
        </button>
    );
}

function RecapPage() {
    const { exemplo, mes } = Route.useSearch();
    const profile = useQuery(meQueryOptions);
    const { config, recapConfig } = useAppConfig();
    const [skipped, setSkipped] = useState(false);
    const { window, recap, loading, failed, progress } = useRecap(
        !exemplo && Boolean(profile.data),
        mes,
        !skipped
    );
    const transition = useCardTransition('open');
    if (!exemplo && !profile.isPending && !profile.data) return <Navigate to="/login" replace />;
    // os meses anteriores são os da Conta: escondidos lá, não abrem pelo endereço
    if (mes && config && !accountOption(config, 'recap')) return <Navigate to="/" replace />;
    const shown = exemplo ? SAMPLE : recap;
    const stories =
        shown && config ? buildRecapStories(shown, { ...DEFAULTS, ...recapConfig }) : [];
    if (stories.length)
        return (
            <WrappedMotion>
                <WrappedPlayer
                    stories={stories}
                    startDelay={transition ? WRAPPED_TRANSITION_MS : 0}
                    product="Recap"
                />
            </WrappedMotion>
        );

    const checking = loading && progress.total > 0;
    let message = checking
        ? `Conferindo a sua frequência: ${progress.answered} de ${plural(progress.total, 'turma', 'turmas')}...`
        : 'Montando o seu recap...';
    if (failed) message = 'Não foi possível carregar as suas turmas. Tente de novo.';
    else if (config && !loading && !profile.isPending) {
        message = window?.open
            ? 'Ainda não há aulas suas neste mês para resumir.'
            : 'Nenhum recap disponível agora.';
    }
    return (
        <main className="fixed inset-0 flex flex-col items-center justify-center gap-6 bg-wrapped-purple px-8 text-center text-white">
            <output className="text-2xl font-black tracking-tight text-balance">{message}</output>
            {checking && <SkipAttendance onSkip={() => setSkipped(true)} />}
            <Link
                to="/"
                className="rounded-full bg-white px-5 py-2 font-bold text-wrapped-ink focus-visible:focus-ring"
            >
                Voltar ao início
            </Link>
        </main>
    );
}
