import { RotateCcw, ZoomIn } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import {
    LAYOUT_LABELS,
    readLayoutMode,
    saveLayoutMode,
    subscribeLayoutMode,
    type LayoutMode
} from '#/lib/layout';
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

/** Linha compacta no perfil que abre pop-up conectado à Visualização para ajustar a escala. */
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
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<string | null>(null);

    const activeMode = layoutMode;
    const baseScale = defaults[activeMode];
    const chosen = overrides[activeMode] ?? null;
    const value = chosen ?? baseScale;
    const anyCustom = MODES.some((mode) => overrides[mode] !== undefined);
    const progress = ((value - SCALE.min) / (SCALE.max - SCALE.min)) * 100;

    const commitCustom = (raw: string) => {
        setDraft(null);
        const parsed = Number.parseInt(raw, 10);
        if (Number.isFinite(parsed)) saveScale(parsed, activeMode);
    };

    return (
        <>
            <div className="-mx-3">
                <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-2.5"
                    onClick={() => {
                        setDraft(null);
                        setOpen(true);
                    }}
                >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <ZoomIn className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                        <span className="block text-sm font-medium">Tamanho da tela</span>
                        <span className="block truncate text-xs text-muted-foreground">
                            {chosen === null
                                ? `${LAYOUT_LABELS[activeMode]} · padrão de ${baseScale}%`
                                : `${LAYOUT_LABELS[activeMode]} personalizado · padrão ${baseScale}%`}
                        </span>
                    </span>
                    <output
                        aria-label="Proporção atual da tela"
                        className="rounded-lg bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary tabular-nums"
                    >
                        {value}%
                    </output>
                </Button>
            </div>

            <Dialog
                open={open}
                onOpenChange={(next) => {
                    setDraft(null);
                    setOpen(next);
                }}
            >
                <DialogContent className="max-h-[90dvh] gap-4 overflow-y-auto sm:max-w-md">
                    <DialogHeader className="pr-8">
                        <DialogTitle>Tamanho da tela</DialogTitle>
                        <DialogDescription>
                            Ajuste a proporção do aplicativo conectada ao modo de visualização
                            ativo.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-col gap-4">
                        <TabFilter
                            label="Modo de visualização"
                            value={activeMode}
                            options={MODES}
                            labels={{
                                auto: `Auto · ${overrides.auto ?? defaults.auto}%`,
                                mobile: `Celular · ${overrides.mobile ?? defaults.mobile}%`,
                                desktop: `PC · ${overrides.desktop ?? defaults.desktop}%`
                            }}
                            onChange={(nextMode) => {
                                setDraft(null);
                                saveLayoutMode(nextMode);
                            }}
                        />

                        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-muted/40 p-3.5">
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-sm font-medium">
                                        {LAYOUT_LABELS[activeMode]}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {chosen === null
                                            ? `Padrão de ${baseScale}%`
                                            : `Personalizado (padrão ${baseScale}%)`}
                                    </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <Input
                                        type="number"
                                        min={SCALE.min}
                                        max={SCALE.max}
                                        step={1}
                                        inputMode="numeric"
                                        aria-label={`Valor personalizado de tamanho para ${LAYOUT_LABELS[activeMode]}`}
                                        className="h-9 w-18 text-right font-semibold tabular-nums"
                                        value={draft ?? String(value)}
                                        onChange={(event) => {
                                            const raw = event.currentTarget.value;
                                            setDraft(raw);
                                            const parsed = Number.parseInt(raw, 10);
                                            if (
                                                Number.isFinite(parsed) &&
                                                parsed >= SCALE.min &&
                                                parsed <= SCALE.max
                                            ) {
                                                saveScale(parsed, activeMode);
                                            }
                                        }}
                                        onBlur={(event) => commitCustom(event.currentTarget.value)}
                                    />
                                    <span className="text-sm font-semibold text-muted-foreground">
                                        %
                                    </span>
                                </div>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <input
                                    type="range"
                                    min={SCALE.min}
                                    max={SCALE.max}
                                    step={1}
                                    aria-label={`Barra de tamanho da tela para ${LAYOUT_LABELS[activeMode]}`}
                                    value={value}
                                    style={{
                                        background: `linear-gradient(to right, var(--primary) 0%, var(--primary) ${progress}%, var(--border) ${progress}%, var(--border) 100%)`
                                    }}
                                    className="h-2 w-full cursor-pointer appearance-none rounded-full accent-primary"
                                    onChange={(event) => {
                                        setDraft(null);
                                        saveScale(Number(event.currentTarget.value), activeMode);
                                    }}
                                />
                                <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                                    <span>{SCALE.min}%</span>
                                    <span>100%</span>
                                    <span>{SCALE.max}%</span>
                                </div>
                            </div>

                            <fieldset
                                aria-label={`Valores padrão para ${LAYOUT_LABELS[activeMode]}`}
                                className="flex flex-wrap gap-1.5 border-0 p-0"
                            >
                                {SCALE.presets.map((preset) => {
                                    const active = value === preset;
                                    return (
                                        <button
                                            key={preset}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => {
                                                setDraft(null);
                                                saveScale(preset, activeMode);
                                            }}
                                            className={cn(
                                                'flex-1 rounded-lg border px-2 py-1 text-xs font-medium tabular-nums transition-colors',
                                                active
                                                    ? 'border-primary bg-primary text-primary-foreground'
                                                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                            )}
                                        >
                                            {preset}%
                                        </button>
                                    );
                                })}
                            </fieldset>
                        </div>
                    </div>

                    <DialogFooter className="flex-wrap gap-2 sm:justify-between">
                        <div className="flex flex-wrap gap-2">
                            {chosen !== null && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setDraft(null);
                                        saveScale(null, activeMode);
                                    }}
                                >
                                    <RotateCcw className="size-3.5" aria-hidden="true" />
                                    Restaurar padrão ({baseScale}%)
                                </Button>
                            )}
                            {anyCustom &&
                                MODES.filter((mode) => overrides[mode] !== undefined).length >
                                    1 && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            setDraft(null);
                                            resetAllScales();
                                        }}
                                    >
                                        Restaurar todos
                                    </Button>
                                )}
                        </div>
                        <Button type="button" onClick={() => setOpen(false)}>
                            Concluir
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
