import { ListTree } from 'lucide-react';

import type { CourseCurriculum } from '#/queries/curriculum';

import { Badge } from '#/components/ui/badge';
import { cn } from '#/lib/shadcn';

const selectClass =
    'h-9 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 text-xs font-medium';

const boxClass = 'flex flex-col gap-2 rounded-xl border border-border bg-card p-3';

/** O lugar do seletor enquanto a matriz chega: ele não empurra o que vem embaixo. */
export function MatrixSelectorSpace() {
    return (
        <div aria-hidden="true" className={cn(boxClass, 'motion-safe:animate-pulse')}>
            <span className="h-5 w-40 max-w-full rounded bg-muted max-[359px]:h-11" />
            <span className="h-14 rounded-lg bg-muted" />
        </div>
    );
}

/** Seletor compacto de matriz curricular para planejamento e simulação de integralização. */
export function MatrixSelector({
    automatic,
    active,
    matrixId,
    onChange,
    className
}: {
    automatic: CourseCurriculum;
    active: CourseCurriculum;
    matrixId?: number;
    onChange: (sigaaId?: number) => void;
    className?: string;
}) {
    const others = automatic.alternatives ?? [];
    const custom = Boolean(matrixId && active.sigaa_id !== automatic.sigaa_id);
    return (
        <div className={cn(boxClass, className)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                    <ListTree className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="font-semibold text-foreground">
                        Matriz {active.code} ({active.valid_from})
                    </span>
                </div>
                <div className="flex items-center gap-1.5">
                    <Badge variant={active.active === false ? 'secondary' : 'default'}>
                        {active.active === false ? 'Inativa' : 'Ativa'}
                    </Badge>
                    <Badge variant="outline">{custom ? 'Selecionada' : 'Automática'}</Badge>
                </div>
            </div>
            {others.length > 0 && (
                <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted-foreground">
                        Trocar matriz curricular usada nos cálculos
                    </span>
                    <select
                        aria-label="Matriz curricular do planejamento"
                        className={selectClass}
                        value={custom ? String(active.sigaa_id) : ''}
                        onChange={(event) => onChange(Number(event.target.value) || undefined)}
                    >
                        <option value="">
                            Automática · {automatic.code} ({automatic.valid_from})
                            {automatic.active === false ? ' · Inativa' : ' · Ativa'}
                        </option>
                        {others.map((option) => (
                            <option key={option.sigaa_id} value={option.sigaa_id}>
                                {option.code} ({option.valid_from})
                                {option.active === false ? ' · Inativa' : ' · Ativa'}
                            </option>
                        ))}
                    </select>
                </label>
            )}
        </div>
    );
}
