import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check } from 'lucide-react';
import { useState } from 'react';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import {
    DPO_PRELIMINARY_DESCRIPTIONS,
    DPO_PRELIMINARY_LABELS,
    DPO_PRELIMINARY_MODES,
    type DpoPreliminaryMode,
    resolveEffectiveDpoPreliminary,
    saveDpoPreliminaryMode,
    useDpoPreliminaryMode
} from '#/lib/dpo-preliminary';
import { cn } from '#/lib/shadcn';
import { useAppConfig } from '#/queries/app-config';

const INDICATOR_QUERY_PATHS = [
    '/public/subjects/comparison',
    '/public/courses/indicators',
    '/public/courses/{course_id}/indicators'
] as const;

export function DpoPreliminarySetting() {
    const queryClient = useQueryClient();
    const { config, dpoPreliminaryEnabled, dpoPreliminaryDefault } = useAppConfig();
    const mode = useDpoPreliminaryMode();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<DpoPreliminaryMode>(mode);

    const effective = resolveEffectiveDpoPreliminary(mode, config);
    const subtitle = !dpoPreliminaryEnabled
        ? 'Restrito a anos fechados pela administração'
        : mode === 'padrao'
          ? `${DPO_PRELIMINARY_LABELS.padrao} (${dpoPreliminaryDefault === 'incluir' ? 'inclui prévia' : 'só fechados'})`
          : DPO_PRELIMINARY_LABELS[mode];

    const handleOpenChange = (next: boolean) => {
        if (next) setDraft(mode);
        setOpen(next);
    };

    const apply = () => {
        saveDpoPreliminaryMode(draft);
        for (const path of INDICATOR_QUERY_PATHS) {
            void queryClient.invalidateQueries({ queryKey: ['get', path] });
        }
        setOpen(false);
    };

    return (
        <>
            <Button
                variant="ghost"
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => handleOpenChange(true)}
                className="-mx-3 h-auto min-h-12 w-[calc(100%+1.5rem)] justify-start gap-3 rounded-none px-3 py-2.5"
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    <CalendarClock className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                    <span className="block">Prévia preliminar do Anuário DPO</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {subtitle} · {effective ? 'prévia visível' : 'só fechados'}
                    </span>
                </span>
            </Button>
            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Dados preliminares do Anuário DPO</DialogTitle>
                        <DialogDescription>
                            Edições preliminares do Anuário Estatístico da UnB trazem o ano-base
                            mais novo antes do fechamento do 2º semestre e herdam a taxa de evasão
                            do último ano fechado.
                        </DialogDescription>
                    </DialogHeader>
                    {!dpoPreliminaryEnabled ? (
                        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                            A exibição de edições preliminares está desativada pela administração no
                            momento. Apenas anos fechados aparecem no destaque.
                        </p>
                    ) : (
                        <fieldset
                            aria-label="Opções de exibição preliminar do DPO"
                            className="flex flex-col gap-2 border-0 p-0"
                        >
                            {DPO_PRELIMINARY_MODES.map((option) => {
                                const selected = draft === option;
                                return (
                                    <button
                                        key={option}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => setDraft(option)}
                                        className={cn(
                                            'flex items-start gap-3 rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                            selected
                                                ? 'border-primary bg-primary/10'
                                                : 'border-border bg-card hover:bg-muted/60'
                                        )}
                                    >
                                        <span
                                            aria-hidden="true"
                                            className={cn(
                                                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                                                selected
                                                    ? 'border-primary bg-primary text-primary-foreground'
                                                    : 'border-muted-foreground/40'
                                            )}
                                        >
                                            {selected && <Check className="size-3" />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-sm font-semibold text-foreground">
                                                {DPO_PRELIMINARY_LABELS[option]}
                                            </span>
                                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                                                {DPO_PRELIMINARY_DESCRIPTIONS[option]}
                                            </span>
                                        </span>
                                    </button>
                                );
                            })}
                        </fieldset>
                    )}
                    <DialogFooter className="gap-2 sm:gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleOpenChange(false)}
                        >
                            Fechar
                        </Button>
                        {dpoPreliminaryEnabled && (
                            <Button type="button" onClick={apply}>
                                Aplicar preferência
                            </Button>
                        )}
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
