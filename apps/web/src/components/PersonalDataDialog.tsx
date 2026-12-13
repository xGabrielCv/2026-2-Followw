import { useNavigate } from '@tanstack/react-router';
import { ShieldAlert } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { blockedNotice, blockedReport, TYPE_LABELS } from '#/lib/personal-block';

const close = () => blockedNotice.set(null);

/** Aviso de que o envio foi recusado por conter um dado pessoal. */
export function PersonalDataDialog() {
    const notice = useSyncExternalStore(
        blockedNotice.subscribe,
        blockedNotice.snapshot,
        blockedNotice.serverSnapshot
    );
    const navigate = useNavigate();
    if (!notice) return null;
    return (
        <Dialog open onOpenChange={(open) => !open && close()}>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <ShieldAlert className="size-8 text-destructive" aria-hidden="true" />
                    <DialogTitle>Dado pessoal identificado</DialogTitle>
                    <DialogDescription>
                        O sistema identificou automaticamente um dado pessoal no que você escreveu.
                        Nada foi enviado. Retire o item e envie de novo.
                    </DialogDescription>
                </DialogHeader>
                <ul className="flex flex-wrap gap-2" aria-label="O que foi identificado">
                    {notice.types.map((type) => (
                        <li
                            key={type}
                            className="rounded-full bg-destructive/10 px-3 py-1 text-sm font-medium text-destructive"
                        >
                            {TYPE_LABELS[type]}
                        </li>
                    ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                    Acha que foi um engano? Abra um chamado. Vai junto só o lugar e o formato do
                    trecho (como ###.###), sem o seu texto.
                </p>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            blockedReport.set(notice);
                            close();
                            void navigate({
                                to: '/suporte',
                                search: { category: 'personal_data_error' }
                            });
                        }}
                    >
                        Abrir um chamado
                    </Button>
                    <Button onClick={close}>Corrigir o texto</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
