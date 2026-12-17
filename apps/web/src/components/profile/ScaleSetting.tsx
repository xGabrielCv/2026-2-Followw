import { Minus, Plus, RotateCcw, ZoomIn } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { LAYOUT_LABELS, readLayoutMode, subscribeLayoutMode, type LayoutMode } from '#/lib/layout';
import {
    BUILTIN_SCALE_DEFAULTS,
    SCALE,
    chosenScales,
    defaultScales,
    resetAllScales,
    saveScale,
    subscribeScale
} from '#/lib/scale';
import { cn } from '#/lib/shadcn';

const MODES: LayoutMode[] = ['auto', 'mobile', 'desktop'];
const EMPTY_OVERRIDES = {};

/** Deixa o app menor ou maior neste aparelho por modo de visualização, sem mexer no zoom do navegador. */
export function ScaleSetting() {
    const layoutMode = useSyncExternalStore(
        subscribeLayoutMode,
        readLayoutMode,
        () => 'auto' as const
    );
    const overrides = useSyncExternalStore(
        subscribeScale,
        chosenScales,
        () => EMPTY_OVERRIDES as Partial<Record<LayoutMode, number>>
    );
    const defaults = useSyncExternalStore(
        subscribeScale,
        defaultScales,
        () => BUILTIN_SCALE_DEFAULTS
    );
    const [targetMode, setTargetMode] = useState<LayoutMode | null>(null);
    const editedMode = targetMode ?? layoutMode;
    const baseScale = defaults[editedMode];
    const chosen = overrides[editedMode] ?? null;
    const value = chosen ?? baseScale;
    const anyCustom = MODES.some((mode) => overrides[mode] !== undefined);

    return (
        <div className="flex flex-col gap-3 py-2.5">
            <div className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <ZoomIn className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium">Tamanho da tela</span>
                    <span className="text-xs text-muted-foreground">
                        {chosen === null
                            ? `${LAYOUT_LABELS[editedMode]} · padrão de ${baseScale}%`
                            : `${LAYOUT_LABELS[editedMode]} ajustado · padrão ${baseScale}%`}
                    </span>
                </div>
                <output
                    aria-label="Proporção atual da tela"
                    className="rounded-lg bg-primary/10 px-2.5 py-1 text-sm font-semibold text-primary tabular-nums"
                >
                    {value}%
                </output>
            </div>

            <TabFilter
                label="Modo para ajustar o tamanho da tela"
                value={editedMode}
                options={MODES}
                labels={{
                    auto: `Auto (${overrides.auto ?? defaults.auto}%)`,
                    mobile: `Celular (${overrides.mobile ?? defaults.mobile}%)`,
                    desktop: `PC (${overrides.desktop ?? defaults.desktop}%)`
                }}
                onChange={setTargetMode}
            />

            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`Diminuir tamanho da tela em ${LAYOUT_LABELS[editedMode]}`}
                    disabled={value <= SCALE.min}
                    onClick={() => saveScale(value - SCALE.step, editedMode)}
                >
                    <Minus className="size-4" aria-hidden="true" />
                </Button>
                <fieldset
                    aria-label={`Atalhos de tamanho da tela para ${LAYOUT_LABELS[editedMode]}`}
                    className="flex flex-1 flex-wrap items-center justify-center gap-1 rounded-xl border-0 bg-muted p-1"
                >
                    {SCALE.presets.map((preset) => {
                        const active = value === preset;
                        return (
                            <button
                                key={preset}
                                type="button"
                                aria-pressed={active}
                                onClick={() => saveScale(preset, editedMode)}
                                className={cn(
                                    'flex-1 rounded-lg px-2 py-1.5 text-xs font-medium tabular-nums transition-all',
                                    active
                                        ? 'bg-card font-semibold text-primary shadow-xs'
                                        : 'text-muted-foreground hover:text-foreground'
                                )}
                            >
                                {preset}%
                            </button>
                        );
                    })}
                </fieldset>
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`Aumentar tamanho da tela em ${LAYOUT_LABELS[editedMode]}`}
                    disabled={value >= SCALE.max}
                    onClick={() => saveScale(value + SCALE.step, editedMode)}
                >
                    <Plus className="size-4" aria-hidden="true" />
                </Button>
            </div>

            {anyCustom && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {chosen !== null && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => saveScale(null, editedMode)}
                        >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Voltar ao padrão ({baseScale}%)
                        </Button>
                    )}
                    {MODES.filter((mode) => overrides[mode] !== undefined).length > 1 && (
                        <Button type="button" variant="ghost" size="sm" onClick={resetAllScales}>
                            Restaurar todos
                        </Button>
                    )}
                </div>
            )}
        </div>
    );
}
