import { Clock3 } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { clearHeld, heldServerSnapshot, heldSnapshot, subscribeHeld } from '#/lib/held-submission';

/** Aviso de que o envio passa por aprovação antes de aparecer. */
export function HeldSubmissionDialog() {
    const notice = useSyncExternalStore(subscribeHeld, heldSnapshot, heldServerSnapshot);
    if (!notice) return null;
    return (
        <Dialog open onOpenChange={(open) => !open && clearHeld()}>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <Clock3 className="size-8 text-primary" aria-hidden="true" />
                    <DialogTitle>Enviado para análise</DialogTitle>
                    <DialogDescription>
                        {notice.subject} passa por aprovação antes de aparecer para outras pessoas.
                        Tempo médio de análise: cerca de {notice.time}.
                    </DialogDescription>
                </DialogHeader>
                <p className="text-xs text-muted-foreground">
                    Só o conteúdo que você escreveu ou anexou vai para análise. Nenhum nome,
                    matrícula ou outra informação que identifique você vai junto.
                </p>
                <Button onClick={clearHeld}>Entendi</Button>
            </DialogContent>
        </Dialog>
    );
}
