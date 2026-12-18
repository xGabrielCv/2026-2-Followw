import { Link } from '@tanstack/react-router';
import { AnimatePresence, m } from 'motion/react';
import { useEffect, useState } from 'react';

import type { WrappedProgress } from '#/lib/wrapped/model';

import { WrappedFrame } from '#/components/wrapped/WrappedFrame';
import { WrappedOpening } from '#/components/wrapped/WrappedOpening';
import { useReducedMotionPreference } from '#/lib/motion';

const MESSAGES = [
    'Contando suas presenças',
    'Fingindo não ver as faltas',
    'Chamando seus colegas',
    'Conferindo as menções'
];

const LOADING_VARIANTS = {
    shown: { opacity: 1, y: 0 },
    finished: {
        opacity: 0,
        y: -10,
        transition: { delay: 0.18, duration: 0.24 }
    }
};

interface WrappedLoadingProps {
    year: number;
    progress?: WrappedProgress | null;
    ready?: boolean;
    finishing?: boolean;
    onFinished?: () => void;
}

function progressLabel(progress: WrappedProgress | null) {
    if (!progress) return 'Procurando suas turmas';
    if (progress.synced >= progress.total && !progress.grades_synced) {
        return 'Conferindo as menções';
    }
    const noun = progress.total === 1 ? 'turma sincronizada' : 'turmas sincronizadas';
    return `${progress.synced} de ${progress.total} ${noun}`;
}

/**
 * Quanto da barra mostrar. A leitura em duas fases (lista de turmas, depois cada turma) deixava a
 * barra parada no começo, que é a parte mais lenta no celular. Aqui a barra segue o andamento real
 * e, entre uma turma e outra, anda devagar até um teto, para nunca parecer travada.
 */
function useLoadingRatio(progress: WrappedProgress | null, ready: boolean) {
    const reduced = useReducedMotionPreference();
    const target = ready
        ? 1
        : progress && !progress.total
          ? 0.95
          : progress
            ? 0.12 + 0.8 * (progress.synced / progress.total)
            : 0.04;
    const [creep, setCreep] = useState(0);
    useEffect(() => {
        if (ready || reduced) return undefined;
        const timer = window.setInterval(
            () => setCreep((value) => value + (Math.min(0.94, target + 0.1) - value) * 0.06),
            300
        );
        return () => window.clearInterval(timer);
    }, [ready, reduced, target]);
    return ready ? 1 : Math.max(target, creep);
}

export function WrappedLoading({
    year,
    progress = null,
    ready = false,
    finishing = false,
    onFinished
}: WrappedLoadingProps) {
    const reduced = useReducedMotionPreference();
    const total = progress?.total || 1;
    const ratio = useLoadingRatio(progress, ready);
    const [message, setMessage] = useState(0);
    useEffect(() => {
        if (ready) return undefined;
        const timer = window.setInterval(
            () => setMessage((index) => (index + 1) % (MESSAGES.length * 2)),
            2200
        );
        return () => window.clearInterval(timer);
    }, [ready]);

    const status = ready
        ? 'Retrospectiva pronta'
        : message % 2 === 0
          ? progressLabel(progress)
          : `${MESSAGES[Math.floor(message / 2)]}…`;

    return (
        <WrappedFrame tone="text-white" background="bg-wrapped-cover">
            <main className="absolute inset-0">
                <WrappedOpening year={year}>
                    <m.div
                        className="mt-3 flex w-full max-w-64 flex-col items-center gap-4"
                        initial={false}
                        variants={LOADING_VARIANTS}
                        animate={finishing ? 'finished' : 'shown'}
                        onAnimationComplete={(variant) => {
                            if (variant === 'finished') onFinished?.();
                        }}
                    >
                        <progress
                            className="sr-only"
                            aria-label={`Preparando seu Wrapped ${year}`}
                            max={total}
                            value={ready ? total : progress?.synced}
                        />
                        <div
                            aria-hidden
                            className="h-2 w-full overflow-hidden bg-wrapped-olive/30 wrapped-tape"
                        >
                            <m.div
                                className="h-full bg-wrapped-cover-progress"
                                initial={false}
                                animate={{ width: `${ratio * 100}%` }}
                                transition={{ duration: reduced ? 0 : 0.2, ease: 'easeOut' }}
                            />
                        </div>
                        <output className="block h-5 text-sm font-bold tabular-nums">
                            {reduced ? (
                                status
                            ) : (
                                <AnimatePresence initial={false} mode="wait">
                                    <m.span
                                        key={status}
                                        className="block"
                                        initial={{ opacity: 0, y: 5 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: -5 }}
                                        transition={{ duration: 0.15 }}
                                    >
                                        {status}
                                    </m.span>
                                </AnimatePresence>
                            )}
                        </output>
                    </m.div>
                </WrappedOpening>
                <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 wrapped-grain opacity-25"
                />
            </main>
        </WrappedFrame>
    );
}

export function WrappedError() {
    return (
        <main className="fixed inset-0 flex flex-col items-center justify-center gap-6 bg-wrapped-earth px-8 text-center text-white">
            <h1 className="text-4xl font-black tracking-tighter">Esse cartaz descolou.</h1>
            <p className="max-w-xs text-lg text-white/85">
                Não conseguimos buscar suas turmas agora. Tente de novo em alguns instantes.
            </p>
            <div className="flex gap-3">
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="focus-visible:focus-ring rounded-full bg-white px-6 py-3 font-bold text-wrapped-ink"
                >
                    Tentar de novo
                </button>
                <Link
                    to="/"
                    className="focus-visible:focus-ring rounded-full bg-white/15 px-6 py-3 font-bold"
                >
                    Voltar
                </Link>
            </div>
        </main>
    );
}
