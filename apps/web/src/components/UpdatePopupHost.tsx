import { useQuery } from '@tanstack/react-query';
import { Link, useHydrated } from '@tanstack/react-router';
import { Bell, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import type { PopupCandidate } from '#/lib/update-popups';

import { Button, buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { whenLocalStorageReady } from '#/lib/local-storage';
import { blocked, popupSlot } from '#/lib/popup-slot';
import { cn } from '#/lib/shadcn';
import {
    afterSeen,
    baseline,
    eventCandidates,
    popupState,
    readPopupState,
    reminderCandidate
} from '#/lib/update-popups';
import { api } from '#/queries/api';
import { useAppConfig } from '#/queries/app-config';
import { classroomsQueryOptions } from '#/queries/classrooms';
import { internshipsQueryOptions } from '#/queries/internships';
import { meQueryOptions } from '#/queries/me';
import { useUpdateSettings, useUserSettings } from '#/queries/settings';

// o lembrete sorteado vale uma vez por abertura do app
let remindersShown = false;
// deixa os avisos mais importantes (novidades, convites) decidirem antes
const SETTLE_MS = 3500;
// lembretes sorteados esperam ainda mais: o aviso do semestre e os convites têm prioridade
const REMINDER_SETTLE_MS = 6000;

const updatesQueryOptions = api.queryOptions(
    'get',
    '/public/config/updates',
    {},
    { staleTime: 5 * 60_000 }
);

/** Aviso de atualização e lembrete raro: um pop-up por vez, com tudo ligado pelo painel. */
export function UpdatePopupHost() {
    const hydrated = useHydrated();
    const { config } = useAppConfig();
    const popups = config?.update_popups;
    const { data: user } = useQuery(meQueryOptions);
    const settings = useUserSettings();
    const update = useUpdateSettings();
    const sharing = settings.shareStatistics === true;
    const enabled = hydrated && Boolean(popups);
    const updates = useQuery({ ...updatesQueryOptions, enabled });
    // só lê o que a atualização em segundo plano da conta já guardou; este aviso não dispara SIGAA
    const classrooms = useQuery({ ...classroomsQueryOptions, enabled: false });
    // só lê o que a atualização em segundo plano da conta já guardou; este aviso não pede o mural
    const internships = useQuery({ ...internshipsQueryOptions, enabled: false });
    const state = useSyncExternalStore(
        popupState.subscribe,
        readPopupState,
        popupState.getServerSnapshot
    );
    const slot = useSyncExternalStore(
        popupSlot.subscribe,
        popupSlot.getSnapshot,
        popupSlot.getServerSnapshot
    );
    const [settled, setSettled] = useState(false);
    const [reminderSettled, setReminderSettled] = useState(false);
    // as preferências (inclusive se já compartilha) são lidas de forma assíncrona
    const [prefsReady, setPrefsReady] = useState(false);
    useEffect(() => {
        void whenLocalStorageReady()
            .catch(() => {})
            .then(() => setPrefsReady(true));
    }, []);
    const [dismissed, setDismissed] = useState<string[]>([]);
    const [asking, setAsking] = useState(false);
    useEffect(() => {
        if (!enabled) return undefined;
        const timer = setTimeout(() => setSettled(true), SETTLE_MS);
        const reminderTimer = setTimeout(() => setReminderSettled(true), REMINDER_SETTLE_MS);
        return () => {
            clearTimeout(timer);
            clearTimeout(reminderTimer);
        };
    }, [enabled]);

    const subjects = useMemo(
        () => classrooms.data?.map((item) => item.subject.code) ?? [],
        [classrooms.data]
    );
    const calendarKeys = useMemo(() => Object.keys(config?.calendar ?? {}), [config?.calendar]);
    const internshipIds = useMemo(() => {
        const ids = internships.data?.map((item) => item.sigaa_id ?? null);
        return ids && !ids.includes(null)
            ? ids.filter((id): id is number => typeof id === 'number')
            : undefined;
    }, [internships.data]);
    // se as turmas não chegarem, os avisos que dependem delas simplesmente não aparecem
    const ready = Boolean(updates.data) && prefsReady && (!user || !classrooms.isPending);
    const [roll] = useState(() => Math.random());
    const [now] = useState(() => Date.now());

    const computed = useMemo<PopupCandidate | null>(() => {
        if (!popups || !settled || !ready) return null;
        const input = {
            config: popups,
            updates: updates.data,
            calendarKeys,
            subjects,
            loggedIn: Boolean(user),
            internshipIds,
            state,
            now,
            roll,
            remindersShown,
            sharing
        };
        const events = eventCandidates(input).find(
            (item) => !dismissed.includes(`${item.kind}:${item.marker}`)
        );
        if (events) return events;
        return reminderSettled ? reminderCandidate({ ...input, remindersShown }) : null;
        // o sorteio e a hora valem para esta abertura do app
    }, [
        popups,
        settled,
        ready,
        updates.data,
        calendarKeys,
        subjects,
        user,
        internshipIds,
        state,
        roll,
        now,
        dismissed,
        sharing,
        reminderSettled
    ]);

    // primeira vez neste aparelho: anota o que já existe e só avisa do que vier depois
    useEffect(() => {
        if (!popups || !settled || !ready) return;
        const next = baseline({
            config: popups,
            updates: updates.data,
            calendarKeys,
            subjects,
            loggedIn: Boolean(user),
            internshipIds,
            state,
            now,
            roll,
            remindersShown
        });
        if (next !== state) popupState.set(next);
    }, [
        popups,
        settled,
        ready,
        updates.data,
        calendarKeys,
        subjects,
        user,
        internshipIds,
        state,
        roll,
        now
    ]);

    // o aviso que apareceu fica fixo até a pessoa responder: gravar o que já foi visto não pode fazê-lo sumir
    const [locked, setLocked] = useState<PopupCandidate | null>(null);
    const candidate = locked ?? computed;
    const slotId = candidate?.kind.startsWith('remind_') ? 'reminder' : 'event';
    const open = candidate !== null && !blocked(slot, slotId);
    if (open && !locked && computed) setLocked(computed);
    useEffect(() => {
        popupSlot.setOrder(popups?.priority);
    }, [popups?.priority]);
    useEffect(() => {
        if (!candidate) return undefined;
        popupSlot.want(slotId, true);
        return () => popupSlot.want(slotId, false);
    }, [candidate, slotId]);
    useEffect(() => {
        if (!open) return undefined;
        popupSlot.set(slotId, true);
        return () => popupSlot.set(slotId, false);
    }, [open, slotId]);
    useEffect(() => {
        if (open && candidate?.kind.startsWith('remind_')) remindersShown = true;
    }, [open, candidate]);

    if (!candidate) return null;
    const finish = (mute = false) => {
        popupState.set(afterSeen(readPopupState(), candidate, { mute, now: Date.now() }));
        setDismissed((list) => [...list, `${candidate.kind}:${candidate.marker}`]);
        setLocked(null);
        setAsking(false);
    };
    const target =
        candidate.kind === 'material' && candidate.subject
            ? { to: '/materiais/$code' as const, params: { code: candidate.subject } }
            : { to: candidate.to };

    return (
        <>
            <Dialog open={open && !asking} onOpenChange={(next) => !next && finish()}>
                <DialogContent
                    automatic
                    className="min-w-0 desk:max-w-md forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]"
                >
                    <DialogHeader>
                        <div className="mb-1 flex items-center gap-2 text-primary">
                            <Bell className="size-5" aria-hidden="true" />
                            <span className="text-xs font-semibold tracking-wide uppercase">
                                {candidate.kind.startsWith('remind_') ? 'Lembrete' : 'Atualização'}
                                {candidate.test ? ' · teste' : ''}
                            </span>
                        </div>
                        <DialogTitle>{candidate.title}</DialogTitle>
                        {candidate.kind === 'remind_share' ? (
                            <DialogDescription
                                render={<div />}
                                className="flex gap-2 rounded-xl bg-warning/15 p-3 text-xs/relaxed text-foreground"
                            >
                                <ShieldCheck
                                    className="mt-0.5 size-4 shrink-0 text-warning"
                                    aria-hidden="true"
                                />
                                <span>{candidate.body}</span>
                            </DialogDescription>
                        ) : (
                            <DialogDescription className="text-xs/relaxed">
                                {candidate.body}
                            </DialogDescription>
                        )}
                    </DialogHeader>
                    {candidate.kind === 'remind_share' && (
                        <button
                            type="button"
                            role="switch"
                            aria-checked={sharing}
                            disabled={update.isPending}
                            onClick={() => update.mutate({ body: { shareStatistics: !sharing } })}
                            className="flex items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm disabled:opacity-60"
                        >
                            <span className="font-medium">Compartilhar os índices</span>
                            <span
                                aria-hidden="true"
                                className={cn(
                                    'relative h-6 w-11 shrink-0 rounded-full transition-colors',
                                    sharing ? 'bg-primary' : 'bg-muted-foreground/30'
                                )}
                            >
                                <span
                                    className={cn(
                                        'absolute top-0.5 left-0.5 size-5 rounded-full bg-background shadow transition-transform',
                                        sharing && 'translate-x-5'
                                    )}
                                />
                            </span>
                        </button>
                    )}
                    <DialogFooter className="flex-col gap-1.5 sm:flex-col sm:justify-stretch">
                        <div className="flex gap-2">
                            <Button
                                size="sm"
                                variant="outline"
                                className="flex-1"
                                onClick={() => finish()}
                            >
                                Continuar
                            </Button>
                            {candidate.kind === 'remind_share' ? (
                                <Button
                                    size="sm"
                                    className="flex-1"
                                    disabled={update.isPending}
                                    onClick={() =>
                                        update.mutate(
                                            { body: { shareStatistics: true } },
                                            { onSuccess: () => finish() }
                                        )
                                    }
                                >
                                    {sharing ? 'Pronto' : candidate.action}
                                </Button>
                            ) : (
                                <Link
                                    {...target}
                                    className={cn(buttonVariants({ size: 'sm' }), 'flex-1')}
                                    onClick={() => finish()}
                                >
                                    {candidate.action}
                                </Link>
                            )}
                        </div>
                        <Button
                            size="sm"
                            variant="ghost"
                            className="text-xs text-muted-foreground"
                            onClick={() => setAsking(true)}
                        >
                            Não mostrar novamente
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog open={open && asking} onOpenChange={(next) => !next && setAsking(false)}>
                <DialogContent automatic className="min-w-0 desk:max-w-sm">
                    <DialogHeader>
                        <DialogTitle>Não mostrar este aviso de novo?</DialogTitle>
                        <DialogDescription>
                            Escolha se quer só dispensar este aviso ou nunca mais receber avisos
                            desse tipo. Dá para mudar de ideia limpando os dados do site.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="flex-col gap-2 sm:flex-row">
                        <Button variant="ghost" onClick={() => setAsking(false)}>
                            Voltar
                        </Button>
                        <Button variant="outline" onClick={() => finish()}>
                            Só este aviso
                        </Button>
                        <Button onClick={() => finish(true)}>Nunca mais deste tipo</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
