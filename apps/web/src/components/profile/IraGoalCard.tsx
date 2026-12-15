import { Target } from 'lucide-react';
import { useState } from 'react';

import type { Grade } from '#/lib/academic-simulation';
import type { Classroom } from '#/queries/classrooms';

import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { MAX_IRA, iraGoal, iraWeight } from '#/lib/ira-goal';
import { formatAcademicIndex } from '#/lib/profile';
import { cn } from '#/lib/shadcn';

const parse = (value: string) => {
    const number = Number(value.replace(',', '.'));
    return value.trim() !== '' && Number.isFinite(number) ? number : null;
};
const format = (value: number) => formatAcademicIndex(value);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Meta de IRA: o que é preciso tirar daqui para frente para chegar ao índice desejado. */
export function IraGoalCard({
    points,
    weight,
    period,
    freeClassrooms,
    onApply
}: {
    /** Pontos e peso do IRA já consolidados, com as menções simuladas. */
    points: number;
    weight: number;
    /** Período do curso no semestre atual; sem ele não há como pesar as disciplinas. */
    period: number | null;
    /** Disciplinas do semestre atual ainda sem menção. */
    freeClassrooms: Classroom[];
    onApply: (classrooms: Classroom[], grade: Grade) => void;
}) {
    const [text, setText] = useState('');
    const [semesters, setSemesters] = useState(0);
    const [hours, setHours] = useState(360);
    const target = parse(text);
    const invalid = target !== null && (target < 0 || target > MAX_IRA);
    const currentWeight =
        period === null
            ? 0
            : freeClassrooms.reduce(
                  (sum, item) => sum + iraWeight(Math.max(0, item.subject.hours ?? 0), period),
                  0
              );
    const result =
        target !== null && !invalid && period !== null && weight > 0
            ? iraGoal({
                  target,
                  points,
                  weight,
                  currentWeight,
                  futureSemesters: semesters,
                  futureHours: hours,
                  period
              })
            : null;
    const now = weight > 0 ? points / weight : null;

    return (
        <section aria-labelledby="simulator-goal">
            <h2 id="simulator-goal" className="mb-2 px-1 text-sm font-semibold">
                Meta de IRA
            </h2>
            <Card className="gap-3 px-4">
                <p className="text-xs text-muted-foreground">
                    Diga o IRA que você quer e veja a menção média que precisa tirar nas disciplinas
                    que faltam. O cálculo usa as menções já simuladas acima.
                </p>
                {period === null || weight <= 0 ? (
                    <p className="text-sm text-muted-foreground">
                        A meta precisa do semestre de ingresso e de menções para calcular o IRA.
                    </p>
                ) : (
                    <>
                        <div className="grid grid-cols-3 gap-2">
                            <label
                                htmlFor="ira-goal-target"
                                className="col-span-3 flex flex-col gap-1 text-xs font-medium sm:col-span-1"
                            >
                                IRA desejado
                                <Input
                                    id="ira-goal-target"
                                    inputMode="decimal"
                                    placeholder={
                                        now === null
                                            ? '4,50'
                                            : `ex.: ${format(Math.min(MAX_IRA, now + 0.2))}`
                                    }
                                    value={text}
                                    aria-invalid={invalid}
                                    onChange={(event) => setText(event.currentTarget.value)}
                                />
                            </label>
                            <label className="col-span-3 flex flex-col gap-1 text-xs font-medium sm:col-span-1">
                                Semestres futuros
                                <select
                                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                                    value={semesters}
                                    onChange={(event) =>
                                        setSemesters(Number(event.currentTarget.value))
                                    }
                                >
                                    {[0, 1, 2, 3, 4, 5, 6].map((value) => (
                                        <option key={value} value={value}>
                                            {value === 0
                                                ? 'Só o semestre atual'
                                                : `+ ${plural(value, 'semestre', 'semestres')}`}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="col-span-3 flex flex-col gap-1 text-xs font-medium sm:col-span-1">
                                Horas por semestre
                                <select
                                    className="h-9 rounded-lg border border-input bg-background px-2 text-sm disabled:opacity-50"
                                    value={hours}
                                    disabled={semesters === 0}
                                    onChange={(event) =>
                                        setHours(Number(event.currentTarget.value))
                                    }
                                >
                                    {[180, 240, 300, 360, 420, 480].map((value) => (
                                        <option key={value} value={value}>
                                            {value}h
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                        {invalid && (
                            <p role="alert" className="text-xs text-destructive">
                                O IRA vai de 0 a 5.
                            </p>
                        )}
                        {now !== null && (
                            <p className="text-xs text-muted-foreground">
                                IRA atual na simulação:{' '}
                                <strong className="text-foreground">{format(now)}</strong>
                            </p>
                        )}
                        {result && (
                            <GoalOutcome
                                result={result}
                                target={target ?? 0}
                                freeClassrooms={freeClassrooms}
                                semesters={semesters}
                                onApply={onApply}
                            />
                        )}
                    </>
                )}
            </Card>
        </section>
    );
}

function GoalOutcome({
    result,
    target,
    freeClassrooms,
    semesters,
    onApply
}: {
    result: ReturnType<typeof iraGoal>;
    target: number;
    freeClassrooms: Classroom[];
    semesters: number;
    onApply: (classrooms: Classroom[], grade: Grade) => void;
}) {
    const only = result.currentOnly;
    const canApply =
        semesters === 0 &&
        result.status === 'possivel' &&
        result.grade &&
        freeClassrooms.length > 0;
    const grade = result.grade;
    const good = result.status === 'atingida' || result.status === 'possivel';
    return (
        <div className="flex flex-col gap-3" aria-live="polite">
            <p
                className={cn(
                    'rounded-xl p-3 text-sm',
                    good ? 'bg-primary/10 text-foreground' : 'bg-destructive/10 text-foreground'
                )}
            >
                {result.status === 'atingida' &&
                    `Você já está com IRA igual ou acima de ${format(target)} na simulação.`}
                {result.status === 'sem-disciplinas' &&
                    'Não há disciplinas sem menção para mudar o índice. Simule menções acima ou inclua semestres futuros.'}
                {result.status === 'impossivel' &&
                    `Com o que falta, não dá para chegar a ${format(target)}: mesmo com SS em tudo o IRA chegaria a ${format(result.ceiling ?? 0)}. Inclua mais semestres futuros ou reduza a meta.`}
                {result.status === 'possivel' && result.requiredAverage !== null && (
                    <>
                        Para chegar a {format(target)} você precisa de média{' '}
                        <strong>
                            {result.requiredAverage.toLocaleString('pt-BR', {
                                maximumFractionDigits: 2,
                                minimumFractionDigits: 2
                            })}
                        </strong>{' '}
                        nas disciplinas que faltam, o equivalente a tirar{' '}
                        <strong>{result.grade}</strong> em todas
                        {result.requiredAverage > 4.5 && ' (praticamente só SS)'}.
                    </>
                )}
            </p>
            {result.status === 'possivel' && semesters > 0 && only && (
                <p className="text-xs text-muted-foreground">
                    {only.status === 'possivel' && only.grade
                        ? `Só com o semestre atual já seria possível, tirando ${only.grade} em tudo.`
                        : only.status === 'atingida'
                          ? 'O semestre atual já basta.'
                          : 'Só com o semestre atual não alcança: os semestres futuros fazem diferença.'}
                </p>
            )}
            {result.status !== 'sem-disciplinas' && (
                <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">
                        IRA final se tirar a mesma menção em tudo que falta
                    </p>
                    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {result.byGrade.map((item) => (
                            <li
                                key={item.grade}
                                className={cn(
                                    'rounded-lg border p-2 text-center',
                                    item.reaches
                                        ? 'border-primary/40 bg-primary/10'
                                        : 'border-border'
                                )}
                            >
                                <span className="block text-xs text-muted-foreground">
                                    {item.grade}
                                </span>
                                <span className="text-sm font-semibold tabular-nums">
                                    {format(item.ira)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {canApply && grade && (
                <Button
                    type="button"
                    variant="outline"
                    className="self-start"
                    onClick={() => onApply(freeClassrooms, grade)}
                >
                    <Target />
                    Simular {grade}{' '}
                    {freeClassrooms.length === 1
                        ? 'na disciplina sem menção'
                        : `nas ${freeClassrooms.length} disciplinas sem menção`}
                </Button>
            )}
        </div>
    );
}
