import { RotateCcw, ZoomIn } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { SettingBlock, SettingOptions } from '#/components/profile/SettingRow';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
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

const EMPTY_OVERRIDES: Partial<Record<LayoutMode, number>> = {};

/** A proporção da tela, uma para cada visualização: muda a da que está em uso. */
export function ScaleSetting() {
    const mode = useSyncExternalStore(subscribeLayoutMode, readLayoutMode, () => 'auto' as const);
    const overrides = useSyncExternalStore(subscribeScale, chosenScales, () => EMPTY_OVERRIDES);
    const defaults = useSyncExternalStore(
        subscribeScale,
        defaultScales,
        () => BUILTIN_SCALE_DEFAULTS
    );
    // o que está sendo digitado, que pode ainda não ser um valor válido
    const [draft, setDraft] = useState<string | null>(null);

    const standard = defaults[mode];
    const chosen = overrides[mode] ?? null;
    const value = chosen ?? standard;
    const progress = ((value - SCALE.min) / (SCALE.max - SCALE.min)) * 100;
    const change = (next: number | null) => {
        setDraft(null);
        saveScale(next, mode);
    };

    return (
        <SettingBlock
            icon={ZoomIn}
            title="Tamanho da tela"
            description={`${LAYOUT_LABELS[mode]} · ${
                chosen === null ? 'no padrão' : `o padrão é ${standard}%`
            }`}
            trailing={
                <span className="flex shrink-0 items-center gap-1.5">
                    <Input
                        type="number"
                        min={SCALE.min}
                        max={SCALE.max}
                        step={1}
                        inputMode="numeric"
                        aria-label="Tamanho da tela em porcentagem"
                        className="h-9 w-16 text-right font-semibold tabular-nums"
                        value={draft ?? String(value)}
                        onChange={(event) => {
                            const raw = event.currentTarget.value;
                            setDraft(raw);
                            const typed = Number.parseInt(raw, 10);
                            if (typed >= SCALE.min && typed <= SCALE.max) saveScale(typed, mode);
                        }}
                        onBlur={(event) => {
                            if (draft === null) return;
                            const typed = Number.parseInt(event.currentTarget.value, 10);
                            if (Number.isFinite(typed)) change(typed);
                            else setDraft(null);
                        }}
                    />
                    <span
                        aria-hidden="true"
                        className="text-sm font-semibold text-muted-foreground"
                    >
                        %
                    </span>
                </span>
            }
        >
            <input
                type="range"
                min={SCALE.min}
                max={SCALE.max}
                step={1}
                aria-label="Barra de tamanho da tela"
                aria-valuetext={`${value}%`}
                value={value}
                style={{
                    background: `linear-gradient(to right, var(--primary) ${progress}%, var(--border) ${progress}%)`
                }}
                className="my-2 h-2 w-full cursor-pointer appearance-none rounded-full accent-primary"
                onChange={(event) => change(Number(event.currentTarget.value))}
            />
            <SettingOptions
                label="Tamanhos prontos"
                value={value}
                options={SCALE.presets}
                text={(preset) => `${preset}%`}
                onChange={change}
                className="min-h-8 text-xs tabular-nums"
            />
            {chosen !== null && (
                <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => change(null)}>
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        Restaurar padrão ({standard}%)
                    </Button>
                    {Object.keys(overrides).length > 1 && (
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setDraft(null);
                                resetAllScales();
                            }}
                        >
                            Restaurar todas as visualizações
                        </Button>
                    )}
                </div>
            )}
        </SettingBlock>
    );
}
