import { ZoomIn } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import { Button } from '#/components/ui/button';
import { SCALE, chosenScale, currentScale, saveScale, subscribeScale } from '#/lib/scale';

/** Deixa o app menor ou maior neste aparelho, sem mexer no zoom do navegador. */
export function ScaleSetting() {
    const scale = useSyncExternalStore(subscribeScale, currentScale, () => 100);
    const chosen = useSyncExternalStore(subscribeScale, chosenScale, () => null);

    return (
        <div className="flex flex-col gap-2 py-2.5">
            <div className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <ZoomIn className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">Tamanho da tela</span>
                    <span className="text-xs text-muted-foreground">
                        {chosen === null ? 'Padrão do app.' : 'Ajustado neste aparelho.'}
                    </span>
                </div>
                <output className="text-sm font-semibold tabular-nums">{scale}%</output>
            </div>
            <input
                type="range"
                className="h-6 w-full accent-primary"
                min={SCALE.min}
                max={SCALE.max}
                step={SCALE.step}
                value={scale}
                aria-label="Tamanho da tela"
                onChange={(event) => saveScale(Number(event.target.value))}
            />
            {chosen !== null && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="self-end"
                    onClick={() => saveScale(null)}
                >
                    Voltar ao padrão
                </Button>
            )}
        </div>
    );
}
