import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';

import {
    runBackgroundSync,
    type SyncStep,
    type WrappedSyncTarget
} from '#/integrations/prefetch/background-sync';
import { migrateLegacyAuthorship } from '#/lib/author-migration';
import { useOnline } from '#/lib/online';
import { electLeader, type LockManagerLike } from '#/lib/tab-leader';
import { configuredPeriod } from '#/lib/wrapped/period';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { menuVisible, useAppConfig } from '#/queries/app-config';
import { meQueryOptions } from '#/queries/me';

// de novo só quando o app volta depois de um tempo fechado ou em segundo plano
const RERUN_AFTER_MS = 30 * 60_000;
const LEADER_LOCK = 'followw-background-sync';
let lastRun: { key: string; at: number } | undefined;

const hasWebLocks = () =>
    typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function';

declare global {
    interface Window {
        // diagnóstico: quanto cada passo levou na última sincronização
        followwSync?: SyncStep[];
    }
}

/** Carrega em segundo plano o que o aluno vai abrir, depois de restaurar o cache salvo. */
export function BackgroundSync() {
    const router = useRouter();
    const queryClient = useQueryClient();
    const restoring = useIsRestoring();
    const online = useOnline();
    const { data: user } = useQuery(meQueryOptions);
    const { config, backgroundSync, wrapped, wrappedPreload, wrappedClassmates, wrappedPeriod } =
        useAppConfig();
    const inWrappedWindow = useWrappedOpen();
    const registration = user?.registration;
    const internships = menuVisible(config, 'estagios');
    const shared = hasWebLocks();
    const [leader, setLeader] = useState(!shared);

    const wrappedTarget = useMemo<WrappedSyncTarget | undefined>(() => {
        if (!user || !wrapped || !wrappedPreload || !inWrappedWindow) return undefined;
        return {
            user,
            period: configuredPeriod(wrappedPeriod),
            withClassmates: wrappedClassmates
        };
    }, [user, wrapped, wrappedPreload, inWrappedWindow, wrappedPeriod, wrappedClassmates]);

    useEffect(() => {
        if (!shared) return undefined;
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- LockManager cumpre o formato usado
        const locks = navigator.locks as unknown as LockManagerLike;
        return electLeader({
            name: LEADER_LOCK,
            locks,
            doc: document,
            onChange: setLeader
        });
    }, [shared]);

    // autoria antiga -> chaves independentes por publicação (uma vez; sem efeito se não houver o que migrar)
    useEffect(() => {
        if (!restoring && online && registration && leader) void migrateLegacyAuthorship();
    }, [restoring, online, registration, leader]);

    // pré-carrega o código da rota /wrapped em segundo plano sem bloquear a navegação atual
    useEffect(() => {
        if (restoring || !online || !wrappedTarget || !leader) return undefined;
        const timer = window.setTimeout(() => {
            void router.preloadRoute({ to: '/wrapped' }).catch(() => {});
        }, 1200);
        return () => window.clearTimeout(timer);
    }, [restoring, online, wrappedTarget, leader, router]);

    useEffect(() => {
        // desligado no painel: o app só busca no SIGAA o que o aluno abre
        if (restoring || !online || !registration || !leader || !config || !backgroundSync)
            return undefined;
        const runKey = `${registration}:${wrappedTarget?.period.key ?? 'no-wrapped'}:${wrappedTarget?.withClassmates ? 1 : 0}`;
        const controller = new AbortController();
        let running: typeof lastRun;
        const run = () => {
            const recent = lastRun?.key === runKey && Date.now() - lastRun.at < RERUN_AFTER_MS;
            if (recent || document.visibilityState !== 'visible') return;
            running = lastRun = { key: runKey, at: Date.now() };
            void runBackgroundSync(queryClient, controller.signal, {
                internships,
                wrapped: wrappedTarget
            }).then((log) => {
                running = undefined;
                window.followwSync = log;
                return log;
            });
        };
        // deixa a tela aparecer primeiro
        const timer = setTimeout(run, 800);
        document.addEventListener('visibilitychange', run);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', run);
            controller.abort();
            // interrompida no meio (ex.: a internet caiu): a próxima não espera os 30 minutos
            if (running && lastRun === running) lastRun = undefined;
        };
    }, [
        queryClient,
        restoring,
        online,
        registration,
        internships,
        leader,
        config,
        backgroundSync,
        wrappedTarget
    ]);

    return null;
}
