import { useQuery } from '@tanstack/react-query';
import { Link, useHydrated } from '@tanstack/react-router';
import { Bell } from 'lucide-react';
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
import { busyWith, popupSlot } from '#/lib/popup-slot';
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

// o lembrete sorteado vale uma vez por abertura do app
let remindersShown = false;
// deixa os avisos mais importantes (novidades, convites) decidirem antes
const SETTLE_MS = 3500;

const updatesQueryOptions = api.queryOptions(
    'get',
    '/public/config/updates',
    {},
    { staleTime: 5 * 60_000, refetchInterval: 10 * 60_000 }
);

/** Aviso de atualização e lembrete raro: um pop-up por vez, com tudo ligado pelo painel. */
export function UpdatePopupHost() {
    const hydrated = useHydrated();
    const { config } = useAppConfig();
    const popups = config?.update_popups;
    const { data: user } = useQuery(meQueryOptions);
    const enabled = hydrated && Boolean(popups);
    const updates = useQuery({ ...updatesQueryOptions, enabled });
    const classrooms = useQuery({ ...classroomsQueryOptions, enabled: enabled && Boolean(user) });
    // só lê o que já está guardado: o mural do SIGAA não é consultado só para avisar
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
    const [dismissed, setDismissed] = useState<string[]>([]);
    const [asking, setAsking] = useState(false);
    useEffect(() => {
        if (!enabled) return undefined;
        const timer = setTimeout(() => setSettled(true), SETTLE_MS);
        return () => clearTimeout(timer);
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
    const ready = Boolean(updates.data) && (!user || !classrooms.isPending);
    const [roll] = useState(() => Math.random());
    const [now] = useState(() => Date.now());

    const candidate = useMemo<PopupCandidate | null>(() => {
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
            remindersShown
        };
        const events = eventCandidates(input).find(
            (item) => !dismissed.includes(`${item.kind}:${item.marker}`)
        );
        return events ?? reminderCandidate({ ...input, remindersShown: remindersShown });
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
        dismissed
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

    const blocked = busyWith(slot, 'whatsnew', 'alert', 'share');
    const open = candidate !== null && !blocked;
    useEffect(() => {
        popupSlot.set('update', open);
        return () => popupSlot.set('update', false);
    }, [open]);
    useEffect(() => {
        if (open && candidate?.kind.startsWith('remind_')) remindersShown = true;
    }, [open, candidate]);

    if (!candidate) return null;
    const finish = (mute = false) => {
        popupState.set(afterSeen(readPopupState(), candidate, { mute, now: Date.now() }));
        setDismissed((list) => [...list, `${candidate.kind}:${candidate.marker}`]);
        setAsking(false);
    };
    const target =
        candidate.kind === 'material' && candidate.subject
            ? { to: '/materiais/$code' as const, params: { code: candidate.subject } }
            : { to: candidate.to };

    return (
        <>
            <Dialog open={open && !asking} onOpenChange={(next) => !next && finish()}>
                <DialogContent className="min-w-0 desk:max-w-md forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]">
                    <DialogHeader>
                        <div className="mb-1 flex items-center gap-2 text-primary">
                            <Bell className="size-5" aria-hidden="true" />
                            <span className="text-xs font-semibold tracking-wide uppercase">
                                {candidate.kind.startsWith('remind_') ? 'Lembrete' : 'Atualização'}
                                {candidate.test ? ' · teste' : ''}
                            </span>
                        </div>
                        <DialogTitle>{candidate.title}</DialogTitle>
                        <DialogDescription className="text-xs/relaxed">
                            {candidate.body}
                        </DialogDescription>
                    </DialogHeader>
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
                            <Link
                                {...target}
                                className={cn(buttonVariants({ size: 'sm' }), 'flex-1')}
                                onClick={() => finish()}
                            >
                                {candidate.action}
                            </Link>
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
                <DialogContent className="min-w-0 desk:max-w-sm">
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
