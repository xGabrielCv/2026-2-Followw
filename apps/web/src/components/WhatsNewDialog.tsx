import { useHydrated } from '@tanstack/react-router';
import { ExternalLink, Sparkles } from 'lucide-react';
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
import { LazyMarkdown } from '#/lib/markdown-lazy';
import { blocked, popupSlot } from '#/lib/popup-slot';
import { shouldAutoShow, whatsNewOpen, whatsNewRequest, whatsNewSeen } from '#/lib/whats-new';
import { useAppConfig } from '#/queries/app-config';

const DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' });

/** "O que há de novo": abre ao entrar no site e quando a pessoa pede pelo Perfil. */
export function WhatsNewDialog() {
    const { whatsNew } = useAppConfig();
    // só a chave (texto): o armazenamento devolve um objeto novo a cada leitura e isso faria o React repetir a tela sem parar
    const seenKey = useSyncExternalStore(
        whatsNewSeen.subscribe,
        () => whatsNewSeen.getSnapshot().key,
        () => whatsNewSeen.getServerSnapshot().key
    );
    const hydrated = useHydrated();
    // fechado nesta abertura do site (a escolha de não ver mais vai para o aparelho)
    const [closed, setClosed] = useState(false);
    const [manual, setManual] = useState(false);
    useEffect(() => whatsNewRequest.subscribe(() => setManual(true)), []);
    const wants = hydrated && (manual || (!closed && shouldAutoShow(whatsNew, seenKey)));
    const slot = useSyncExternalStore(
        popupSlot.subscribe,
        popupSlot.getSnapshot,
        popupSlot.getServerSnapshot
    );
    // pedido pelo Perfil abre na hora; o automático espera a vez definida no painel
    const open = wants && (manual || !blocked(slot, 'whatsnew'));
    useEffect(() => {
        popupSlot.want('whatsnew', wants);
        return () => popupSlot.want('whatsnew', false);
    }, [wants]);
    useEffect(() => {
        whatsNewOpen.set(open);
        popupSlot.set('whatsnew', open);
        return () => {
            whatsNewOpen.set(false);
            popupSlot.set('whatsnew', false);
        };
    }, [open]);
    const close = () => {
        setClosed(true);
        setManual(false);
    };

    if (!whatsNew) return null;
    const forced = whatsNew.display === 'forced';
    const published = whatsNew.published_at ? new Date(whatsNew.published_at) : null;

    return (
        <Dialog open={open} onOpenChange={(next) => !next && close()}>
            <DialogContent
                automatic
                className="flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col gap-3 overflow-hidden desk:max-w-lg forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]"
                showCloseButton={!forced}
            >
                <DialogHeader>
                    <div className="mb-1 flex items-center gap-2 text-primary">
                        <Sparkles className="size-5" aria-hidden="true" />
                        <span className="text-xs font-semibold tracking-wide uppercase">
                            O que há de novo
                        </span>
                    </div>
                    <DialogTitle>{whatsNew.title}</DialogTitle>
                    <DialogDescription>
                        {[
                            whatsNew.version && `Versão ${whatsNew.version}`,
                            published && !Number.isNaN(published.getTime())
                                ? DATE.format(published)
                                : null
                        ]
                            .filter(Boolean)
                            .join(' · ') || 'Novidades do Followw'}
                    </DialogDescription>
                </DialogHeader>
                <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-muted/40 p-3">
                    <LazyMarkdown>{whatsNew.body}</LazyMarkdown>
                </div>
                {whatsNew.url && (
                    <a
                        href={whatsNew.url}
                        target="_blank"
                        rel="external noopener noreferrer"
                        className="inline-flex items-center gap-1 self-start text-xs font-medium text-primary"
                    >
                        Ver no GitHub
                        <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                )}
                <DialogFooter className="flex-col gap-2 sm:flex-row">
                    {(whatsNew.display === 'normal' || whatsNew.display === 'test') && (
                        <Button
                            variant="outline"
                            onClick={() => {
                                if (whatsNew.display === 'normal')
                                    whatsNewSeen.set({ key: whatsNew.key });
                                close();
                            }}
                        >
                            Não mostrar novamente
                        </Button>
                    )}
                    <Button onClick={close}>Continuar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
