import type { components } from '#/queries/schema.gen';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { ApiError } from '#/queries/errors';

export type LinkOption = components['schemas']['LinkOption'];

/** Os vínculos que vieram na recusa do login, ou `null` se o erro é outro. */
export function linksFrom(error: unknown): LinkOption[] | null {
    if (!(error instanceof ApiError) || error.status !== 409) return null;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- o corpo do 409 é o LinkList da API
    const detail = error.detail as components['schemas']['LinkList'] | undefined;
    return detail?.links ?? null;
}

export function LinkChooser({
    links,
    pending,
    onChoose,
    onClose
}: {
    links: LinkOption[] | null;
    pending: boolean;
    onChoose: (id: string) => void;
    onClose: () => void;
}) {
    return (
        <Dialog open={links !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Escolha o seu vínculo</DialogTitle>
                    <DialogDescription>
                        Sua conta tem mais de um vínculo na UnB. A escolha fica só neste navegador.
                    </DialogDescription>
                </DialogHeader>
                <ul className="flex flex-col gap-2">
                    {links?.map((link) => (
                        <li key={link.id}>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-auto w-full flex-col items-start gap-0.5 py-3 text-left whitespace-normal"
                                disabled={pending || !link.supported}
                                onClick={() => onChoose(link.id)}
                            >
                                <span className="font-bold">{link.description || link.kind}</span>
                                <span className="text-xs text-muted-foreground">
                                    {[link.kind, link.registration, link.active ? null : 'inativo']
                                        .filter(Boolean)
                                        .join(' · ')}
                                    {!link.supported && ' · ainda não suportado'}
                                </span>
                            </Button>
                        </li>
                    ))}
                </ul>
            </DialogContent>
        </Dialog>
    );
}
