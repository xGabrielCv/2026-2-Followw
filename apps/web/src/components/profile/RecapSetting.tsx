import { Link } from '@tanstack/react-router';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { useState } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { monthLabel } from '#/lib/recap/build';
import { useRecapHistory } from '#/lib/recap/use-recap';

/** Item de Conta: rever o recap dos meses anteriores, como no Wrapped. */
export function RecapSetting() {
    const [open, setOpen] = useState(false);
    const { available, months, loading, failed } = useRecapHistory(open);
    if (!available) return null;
    let empty = 'Ainda não há meses com aulas suas para rever.';
    if (loading) empty = 'Carregando os seus meses...';
    if (failed) empty = 'Não foi possível carregar as suas turmas. Tente de novo.';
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
                    <CalendarDays className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                    <span className="block">Recap do mês</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        Reveja os meses anteriores
                    </span>
                </span>
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Seus recaps</DialogTitle>
                        <DialogDescription>
                            Calculados neste aparelho com as suas turmas. Nada é guardado no
                            servidor.
                        </DialogDescription>
                    </DialogHeader>
                    {months.length === 0 ? (
                        <p className="text-sm text-muted-foreground">{empty}</p>
                    ) : (
                        <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                            {months.map((month) => (
                                <li key={month}>
                                    <Link
                                        to="/recap"
                                        search={{ mes: month }}
                                        onClick={() => setOpen(false)}
                                        className="flex min-h-11 items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-muted/60 focus-visible:focus-ring"
                                    >
                                        <span>{monthLabel(month)}</span>
                                        <ArrowRight className="size-4" aria-hidden="true" />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
