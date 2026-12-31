import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import {
    availablePeriods,
    configuredPeriod,
    countsInWrapped,
    defaultWrappedPeriod
} from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

/** Item de Conta: abre o Wrapped atual e deixa rever os de períodos anteriores. */
export function WrappedSetting() {
    const { wrapped, wrappedAccount, wrappedPeriod } = useAppConfig();
    const inWindow = useWrappedOpen();
    const [open, setOpen] = useState(false);
    const { data: classrooms } = useQuery({
        ...allClassroomsQueryOptions,
        enabled: wrapped && wrappedAccount && open
    });
    const periods = useMemo(
        () =>
            availablePeriods(
                (classrooms ?? [])
                    .filter((classroom) => countsInWrapped(classroom))
                    .map((classroom) => classroom.semester)
            ),
        [classrooms]
    );
    if (!wrapped || !wrappedAccount) return null;
    const current = configuredPeriod(wrappedPeriod);
    return (
        <>
            <Button
                variant="ghost"
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen(true)}
                className="-mx-3 h-auto min-h-12 w-[calc(100%+1.5rem)] max-w-none justify-start gap-3 rounded-none px-3 py-2.5"
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Sparkles className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                    <span className="block">Wrapped</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {inWindow
                            ? `Seu período ${current.label} e os anteriores`
                            : 'Seus períodos anteriores'}
                    </span>
                </span>
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Seu Wrapped</DialogTitle>
                        <DialogDescription>
                            Calculado neste aparelho com as suas turmas. Nada é guardado no
                            servidor.
                        </DialogDescription>
                    </DialogHeader>
                    <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                        {[
                            ...(inWindow ? [current] : []),
                            ...periods.filter(
                                (period) =>
                                    period.key !== current.key &&
                                    period.year < defaultWrappedPeriod().year
                            )
                        ].map((period) => (
                            <li key={period.key}>
                                <Link
                                    to="/wrapped"
                                    search={{ periodo: period.key }}
                                    onClick={() => setOpen(false)}
                                    className="flex min-h-11 items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-muted/60 focus-visible:focus-ring"
                                >
                                    <span>
                                        Wrapped {period.label}
                                        {period.key === current.key && (
                                            <span className="ml-2 text-xs text-muted-foreground">
                                                atual
                                            </span>
                                        )}
                                    </span>
                                    <ArrowRight className="size-4" aria-hidden="true" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </DialogContent>
            </Dialog>
        </>
    );
}
