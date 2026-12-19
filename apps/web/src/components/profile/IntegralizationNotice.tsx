import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { blocked, popupSlot } from '#/lib/popup-slot';
import { appConfigQueryOptions } from '#/queries/app-config';

const SLOT = 'integralization-estimate';

export function IntegralizationNotice({ onBack }: { onBack: () => void }) {
    const [dismissed, setDismissed] = useState(false);
    const { data, isPending } = useQuery(appConfigQueryOptions);
    const config = data?.update_popups?.integralization_notice;
    const slot = useSyncExternalStore(
        popupSlot.subscribe,
        popupSlot.getSnapshot,
        popupSlot.getServerSnapshot
    );
    const wantsOpen = !dismissed && !isPending && config?.enabled !== false;
    const open = wantsOpen && !blocked(slot, SLOT);

    useEffect(() => {
        if (!wantsOpen) return undefined;
        popupSlot.want(SLOT, true);
        return () => popupSlot.want(SLOT, false);
    }, [wantsOpen]);

    useEffect(() => {
        if (!open) return undefined;
        popupSlot.set(SLOT, true);
        return () => popupSlot.set(SLOT, false);
    }, [open]);

    return (
        <Dialog open={open} onOpenChange={(next) => !next && setDismissed(true)}>
            <DialogContent automatic className="gap-4 sm:max-w-lg">
                <DialogHeader className="pr-8">
                    <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-warning/15 px-2.5 py-1 text-xs font-semibold text-warning">
                        <AlertTriangle className="size-3.5" aria-hidden="true" />
                        Uso apenas como estimativa
                    </div>
                    <DialogTitle>
                        {config?.title || 'A integralização futura é uma estimativa'}
                    </DialogTitle>
                    <DialogDescription className="whitespace-pre-line">
                        {config?.introduction ||
                            'A projeção parte das horas e pendências disponíveis nesta consulta.'}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-3 text-sm leading-relaxed text-muted-foreground">
                    <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-foreground">
                        <p className="font-semibold">
                            {config?.semester_end_title ||
                                'No fim do semestre, o SIGAA pode levar mais tempo para atualizar a integralização'}
                        </p>
                        <p className="mt-1 whitespace-pre-line text-muted-foreground">
                            {config?.semester_end_message ||
                                'Uma disciplina pode já aparecer como concluída no histórico enquanto suas horas ainda estão pendentes na integralização. Nesse intervalo, a estimativa pode ficar abaixo do resultado após a atualização.'}
                        </p>
                    </div>
                    <p className="whitespace-pre-line">
                        {config?.rounding_message || (
                            <>
                                <strong className="text-foreground">
                                    Percentual em número inteiro.
                                </strong>{' '}
                                O SIGAA pode exibir um percentual inteiro. Por exemplo, um valor com
                                casas decimais, como 68,5%, pode aparecer como 68% no sistema.
                            </>
                        )}
                    </p>
                    <p className="rounded-xl border border-info/30 bg-info/10 p-3 whitespace-pre-line text-foreground">
                        {config?.curriculum_message ||
                            'A projeção usa os dados disponíveis da matriz e pode deixar de fora regras específicas do projeto pedagógico do curso (PPC). Consulte o SIGAA para confirmar o percentual oficial.'}
                    </p>
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onBack}>
                        Voltar
                    </Button>
                    <Button type="button" onClick={() => setDismissed(true)}>
                        Continuar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
