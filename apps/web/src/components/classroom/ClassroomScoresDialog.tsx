import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import type { Need, ScoreItem } from '#/lib/classroom-scores';

import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import {
    formatScore,
    MAX_SCORE,
    MAX_SCORE_ITEMS,
    MAX_SCORE_NAME,
    MAX_WEIGHT,
    mentionFor,
    scoreSummary
} from '#/lib/classroom-scores';
import { cn } from '#/lib/shadcn';

interface ClassroomScoresDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    subject: string;
    items: ScoreItem[];
    planned: string[];
    onSave: (items: ScoreItem[]) => void;
}

// os campos ficam como foram digitados; só o que é número válido entra na conta
interface Row {
    id: string;
    name: string;
    weight: string;
    score: string;
}

const typed = (value: number) => String(value).replace('.', ',');
const parse = (value: string) =>
    /^\d{1,3}([.,]\d{1,2})?$/.test(value.trim()) ? Number(value.trim().replace(',', '.')) : null;

const newRow = (name = ''): Row => ({ id: crypto.randomUUID(), name, weight: '1', score: '' });
const toRow = ({ id, name, weight, score }: ScoreItem): Row => ({
    id,
    name,
    weight: typed(weight),
    score: score === null ? '' : typed(score)
});

const weightOf = ({ weight }: Row) => {
    const value = parse(weight);
    return value !== null && value > 0 && value <= MAX_WEIGHT ? value : null;
};
const scoreOf = ({ score }: Row) => {
    const value = parse(score);
    return value !== null && value <= MAX_SCORE ? value : null;
};
const invalidScore = (row: Row) => row.score.trim() !== '' && scoreOf(row) === null;
const invalidRow = (row: Row) => weightOf(row) === null || invalidScore(row);

const sameName = (a: string, b: string) =>
    a.trim().localeCompare(b.trim(), 'pt-BR', { sensitivity: 'base' }) === 0;

export function ClassroomScoresDialog({
    open,
    onOpenChange,
    subject,
    ...props
}: ClassroomScoresDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Calculadora de notas</DialogTitle>
                    <DialogDescription>{subject}</DialogDescription>
                </DialogHeader>
                {open && <ScoresPanel {...props} />}
            </DialogContent>
        </Dialog>
    );
}

export function ScoresPanel({
    items,
    planned,
    onSave
}: Pick<ClassroomScoresDialogProps, 'items' | 'planned' | 'onSave'>) {
    const [rows, setRows] = useState<Row[]>(() =>
        items.length > 0 ? items.map(toRow) : [newRow()]
    );
    const invalid = rows.some(invalidRow);
    const missing = planned.filter((name) => !rows.some((row) => sameName(row.name, name)));

    const change = (next: Row[]) => {
        setRows(next);
        // com um número errado na tela, o que já estava guardado fica como está
        if (next.some(invalidRow)) return;
        onSave(
            next
                .filter((row) => row.name.trim() || row.score.trim())
                .map((row) => ({
                    id: row.id,
                    name: row.name.trim(),
                    weight: weightOf(row) ?? 1,
                    score: scoreOf(row)
                }))
        );
    };
    const edit = (id: string, field: 'name' | 'weight' | 'score', value: string) =>
        change(rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
    const fromPlan = () => {
        const typedRows = rows.filter((row) => row.name.trim() || row.score.trim());
        change([...typedRows, ...missing.map(newRow)].slice(0, MAX_SCORE_ITEMS));
    };

    return (
        <>
            <div className="flex flex-col gap-2">
                <div
                    aria-hidden="true"
                    className="grid grid-cols-[minmax(0,1fr)_3.75rem_3.75rem_2rem] gap-2 text-xs font-medium text-muted-foreground"
                >
                    <span>Avaliação</span>
                    <span>Peso</span>
                    <span>Nota</span>
                </div>
                <ul className="flex flex-col gap-2">
                    {rows.map((row, index) => {
                        const label = row.name.trim() || `avaliação ${index + 1}`;
                        return (
                            <li
                                key={row.id}
                                className="grid grid-cols-[minmax(0,1fr)_3.75rem_3.75rem_2rem] items-center gap-2"
                            >
                                <Input
                                    aria-label={`Nome da avaliação ${index + 1}`}
                                    value={row.name}
                                    maxLength={MAX_SCORE_NAME}
                                    placeholder={`Ex.: Prova ${index + 1}`}
                                    onChange={(event) => edit(row.id, 'name', event.target.value)}
                                />
                                <Input
                                    aria-label={`Peso de ${label}`}
                                    aria-invalid={weightOf(row) === null}
                                    inputMode="decimal"
                                    className="tabular-nums"
                                    value={row.weight}
                                    maxLength={6}
                                    onChange={(event) => edit(row.id, 'weight', event.target.value)}
                                />
                                <Input
                                    aria-label={`Nota de ${label}`}
                                    aria-invalid={invalidScore(row)}
                                    inputMode="decimal"
                                    className="tabular-nums"
                                    value={row.score}
                                    maxLength={5}
                                    placeholder="–"
                                    onChange={(event) => edit(row.id, 'score', event.target.value)}
                                />
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Remover ${label}`}
                                    onClick={() => change(rows.filter(({ id }) => id !== row.id))}
                                >
                                    <Trash2 aria-hidden="true" />
                                </Button>
                            </li>
                        );
                    })}
                </ul>
                <div className="flex flex-wrap gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={rows.length >= MAX_SCORE_ITEMS}
                        onClick={() => setRows([...rows, newRow()])}
                    >
                        <Plus aria-hidden="true" />
                        Avaliação
                    </Button>
                    {missing.length > 0 && rows.length < MAX_SCORE_ITEMS && (
                        <Button variant="outline" size="sm" onClick={fromPlan}>
                            Trazer do plano de ensino
                        </Button>
                    )}
                </div>
            </div>
            {invalid ? (
                <p role="alert" className="text-xs text-destructive">
                    Use peso maior que zero e nota de 0 a 10. Deixe a nota vazia se ainda não saiu.
                </p>
            ) : (
                <Result items={items} />
            )}
            <p className="text-xs text-muted-foreground">
                A conta usa a tabela de menções do Regimento Geral da UnB e fica só neste aparelho.
                Vale o critério do professor. Com menos de 75% de presença a menção é SR, seja qual
                for a nota.
            </p>
        </>
    );
}

const STATUS = { garantida: 'já garantida', impossivel: 'não dá mais' } as const;

function Result({ items }: { items: ScoreItem[] }) {
    const { average, complete, needs } = scoreSummary(items);
    if (items.length === 0) return null;
    return (
        <section aria-label="Resultado" className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3">
            {average !== null && (
                <p className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">
                        {complete ? 'Média final' : 'Média até aqui'}
                    </span>
                    <span className="font-semibold text-primary tabular-nums">
                        {formatScore(average)}
                        {complete && ` · ${mentionFor(average)}`}
                    </span>
                </p>
            )}
            {needs.length > 0 && (
                <>
                    <p className="text-xs text-muted-foreground">
                        Média que você precisa tirar no que falta:
                    </p>
                    <dl className="flex flex-col gap-1">
                        {needs.toReversed().map((need) => (
                            <div key={need.mention} className="flex justify-between gap-2">
                                <dt className="font-medium">{need.mention}</dt>
                                <dd
                                    className={cn(
                                        'tabular-nums',
                                        need.status !== 'precisa' && 'text-muted-foreground'
                                    )}
                                >
                                    {needText(need)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </>
            )}
        </section>
    );
}

const needText = (need: Need) =>
    need.status === 'precisa' ? formatScore(need.score) : STATUS[need.status];
