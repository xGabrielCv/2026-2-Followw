import { lazy, type ComponentType } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { reloadAfterSaving, untilReload } from '#/lib/chunk-reload';

const reload = () => void reloadAfterSaving();

/**
 * O `lazy` do React para uma parte da tela que chega em outro arquivo. Com a rede ruim o arquivo pode
 * não baixar, e sem o plano B a página inteira viraria a tela de erro por causa daquela parte.
 */
export const late = <Props extends object>(
    load: () => Promise<ComponentType<Props>>,
    Missing: ComponentType<Props>
) =>
    lazy(() =>
        load()
            .then((component) => untilReload(component))
            .then(
                (component) => ({ default: component }),
                () => ({ default: Missing })
            )
    );

/** No lugar de um enfeite: sem ele, a tela segue completa. */
export const Nothing = () => null;

/** No lugar de algo que a pessoa esperava ver. O navegador guarda a falha: só recarregar busca de novo. */
export const MissingPart = () => (
    <output className="block text-center text-sm text-muted-foreground">
        Esta parte não terminou de baixar.{' '}
        <button
            type="button"
            onClick={reload}
            className="font-semibold text-primary underline-offset-4 hover:underline"
        >
            Recarregar
        </button>
    </output>
);

/** No lugar de uma janela, para o toque não parecer ignorado. */
export function MissingWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                    <DialogTitle>Não deu para abrir</DialogTitle>
                    <DialogDescription>
                        Esta janela não terminou de baixar. Confira a internet e recarregue a
                        página.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button onClick={reload}>Recarregar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
