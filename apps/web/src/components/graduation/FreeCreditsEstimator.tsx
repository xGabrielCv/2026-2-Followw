import { Info, Layers } from 'lucide-react';
import { useState } from 'react';

import { hours } from '#/components/graduation/Sections';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { useAppConfig } from '#/queries/app-config';

export function FreeCreditsEstimator({
    pendingOptionalHours,
    pendingComplementaryHours
}: {
    pendingOptionalHours?: number;
    pendingComplementaryHours?: number;
}) {
    const { freeCreditSim } = useAppConfig();
    const [freeCredits, setFreeCredits] = useState(0);
    const [extensionHours, setExtensionHours] = useState(0);
    const [complementaryHours, setComplementaryHours] = useState(0);

    if (!freeCreditSim) return null;

    const freeHours = Math.max(0, freeCredits) * 15;
    const totalSimulated =
        freeHours + Math.max(0, extensionHours) + Math.max(0, complementaryHours);
    const totalPending = (pendingOptionalHours ?? 0) + (pendingComplementaryHours ?? 0);
    const remaining = Math.max(0, totalPending - totalSimulated);

    return (
        <Card className="flex flex-col gap-3 p-4 text-xs">
            <div className="flex items-center gap-2">
                <Layers className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">
                    Estimador geral de módulo livre, extensão e complementares
                </h3>
            </div>
            <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-950 dark:text-amber-100">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>
                    Estimativa institucional geral (1 crédito = 15 h). O Followw não aplica limites
                    internos de cada PPC/matriz sobre máximo de módulo livre, extensão obrigatória
                    ou teto por atividade complementar. Confira sempre o regulamento do seu curso.
                </span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                    <label htmlFor="free-credits-input" className="font-medium text-foreground">
                        Créditos livres (15h/cred)
                    </label>
                    <Input
                        id="free-credits-input"
                        type="number"
                        min={0}
                        max={60}
                        step={1}
                        value={freeCredits}
                        onChange={(event) =>
                            setFreeCredits(Math.max(0, Number(event.target.value) || 0))
                        }
                    />
                    <span className="text-[11px] text-muted-foreground">
                        {hours(freeHours)} equivalentes
                    </span>
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor="ext-hours-input" className="font-medium text-foreground">
                        Horas de extensão (ACE)
                    </label>
                    <Input
                        id="ext-hours-input"
                        type="number"
                        min={0}
                        max={800}
                        step={15}
                        value={extensionHours}
                        onChange={(event) =>
                            setExtensionHours(Math.max(0, Number(event.target.value) || 0))
                        }
                    />
                </div>
                <div className="flex flex-col gap-1">
                    <label htmlFor="comp-hours-input" className="font-medium text-foreground">
                        Atividades complementares (h)
                    </label>
                    <Input
                        id="comp-hours-input"
                        type="number"
                        min={0}
                        max={600}
                        step={15}
                        value={complementaryHours}
                        onChange={(event) =>
                            setComplementaryHours(Math.max(0, Number(event.target.value) || 0))
                        }
                    />
                </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 tabular-nums">
                <span>
                    Total planejado:{' '}
                    <strong className="text-primary">{hours(totalSimulated)}</strong>
                </span>
                {totalPending > 0 && (
                    <span>
                        Saldo frente ao pendente no SIGAA ({hours(totalPending)}):{' '}
                        <strong className="text-foreground">
                            {remaining === 0
                                ? 'coberto (estimativa)'
                                : `faltam ${hours(remaining)}`}
                        </strong>
                    </span>
                )}
            </div>
        </Card>
    );
}
