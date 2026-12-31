import { Sparkles } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';

import type { PlannedClass, SchedulePlan } from '#/lib/planned-schedule';
import type { Result, Shift, Weight } from '#/lib/schedule-optimizer';
import type { OptimizerJob } from '#/lib/schedule-optimizer.worker';

import { Button } from '#/components/ui/button';
import { Checkbox } from '#/components/ui/checkbox';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '#/components/ui/select';
import { createPlan, MAX_PLANS, plannedSchedule } from '#/lib/planned-schedule';
import { describeSchedule, WEEKDAYS_SHORT } from '#/lib/schedule';
import { DEFAULT_PREFERENCES, SHIFT_LABELS, subjectsFromPlans } from '#/lib/schedule-optimizer';
import { OptimizerUnavailable, runOptimizer } from '#/lib/schedule-optimizer-runner';

const EMPTY_CODES: readonly string[] = [];

const WEIGHT_LABELS: Record<Weight, string> = { 0: 'Ignorar', 1: 'Pouco', 2: 'Normal', 3: 'Muito' };
const CRITERIA = [
    ['fewerDays', 'Menos dias no campus'],
    ['fewerGaps', 'Menos janelas entre aulas'],
    ['avoidShifts', 'Evitar os turnos marcados'],
    ['balance', 'Carga equilibrada nos dias'],
    ['progress', 'Encaixar as matérias opcionais']
] as const;
const SHIFTS: Shift[] = ['morning', 'afternoon', 'night'];
const WORKDAYS = [1, 2, 3, 4, 5, 6];

const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

/**
 * Simulador 2.0: monta grades sem choque a partir das turmas que o aluno já pôs nas suas grades do
 * semestre e ordena pelas preferências. Tudo roda no aparelho; não promete vaga.
 */
export function SuggestedPlans({
    plans,
    semester,
    maxHours,
    completedCodes = EMPTY_CODES
}: {
    plans: SchedulePlan[];
    semester: string;
    maxHours: number | null;
    completedCodes?: readonly string[];
}) {
    const id = useId();
    const pool = useMemo(
        () =>
            plans
                .flatMap((plan) => plan.items)
                .filter((item): item is PlannedClass => item.semester === semester),
        [plans, semester]
    );
    const [optional, setOptional] = useState<Set<string>>(new Set());
    const [blocked, setBlocked] = useState<number[]>([]);
    const [avoid, setAvoid] = useState<Shift[]>([]);
    const [strict, setStrict] = useState(false);
    const [weights, setWeights] = useState(DEFAULT_PREFERENCES.weights);
    const subjects = useMemo(() => subjectsFromPlans(pool, optional), [pool, optional]);
    // escolhas do aluno: mudar qualquer uma apaga a sugestão até ele pedir de novo
    const choices = useMemo<OptimizerJob>(
        () => ({
            subjects,
            preferences: {
                ...DEFAULT_PREFERENCES,
                blockedWeekdays: blocked,
                avoidShifts: avoid,
                weights,
                requireConfirmedRequirements: strict
            }
        }),
        [subjects, blocked, avoid, weights, strict]
    );
    // histórico e limite de créditos chegam da rede e podem vir depois do clique: só refazem a conta pedida
    const codesKey = completedCodes.toSorted().join('|');
    const job = useMemo<OptimizerJob>(
        () => ({
            subjects: choices.subjects,
            preferences: {
                ...choices.preferences,
                maxHours,
                completedCodes: codesKey ? codesKey.split('|') : []
            }
        }),
        [choices, maxHours, codesKey]
    );
    const [asked, setAsked] = useState<{ choices: OptimizerJob } | null>(null);
    const [outcome, setOutcome] = useState<{
        job: OptimizerJob;
        output: Result | null;
        offline?: boolean;
    } | null>(null);
    const wanted = asked?.choices === choices;
    const done = wanted && outcome?.job === job;
    const busy = wanted && !done;
    const failed = done && !outcome.output;
    const result = done ? outcome.output : null;
    useEffect(() => {
        if (asked?.choices !== choices) return undefined;
        const controller = new AbortController();
        const finish = (output: Result | null, offline = false) => {
            if (!controller.signal.aborted) setOutcome({ job, output, offline });
        };
        runOptimizer(job, controller.signal).then(
            (output) => finish(output),
            (error: unknown) => finish(null, error instanceof OptimizerUnavailable)
        );
        return () => controller.abort();
    }, [asked, choices, job]);

    if (subjects.length < 2) return null;

    const run = () => {
        setOutcome(null);
        setAsked({ choices });
    };
    return (
        <section className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/8">
            <h2 className="flex items-center gap-2 text-base font-semibold">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Sugerir grades
            </h2>
            <p className="text-sm text-muted-foreground">
                Usa as turmas que você já colocou nas suas grades de {semester}: cada matéria pode
                ter várias turmas de opção. O app monta combinações sem choque e explica a escolha.
                Requisitos ausentes e vagas precisam de conferência no SIGAA. A prévia permite
                matérias cujos requisitos você pretende cumprir antes do semestre escolhido.
            </p>
            <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Matérias</legend>
                <p className="text-xs text-muted-foreground">
                    Marcadas entram em todas as sugestões. Desmarque para incluir só se couber.
                </p>
                {subjects.map((subject) => (
                    <div
                        key={subject.code}
                        className="flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-sm"
                    >
                        <Checkbox
                            id={`${id}-subject-${subject.code}`}
                            checked={subject.required}
                            onCheckedChange={() =>
                                setOptional(new Set(toggle([...optional], subject.code)))
                            }
                            aria-label={`Incluir ${subject.name} em todas as sugestões`}
                        />
                        <label
                            htmlFor={`${id}-subject-${subject.code}`}
                            className="flex min-w-0 flex-1 flex-col gap-1"
                        >
                            <span className="font-medium">{subject.name}</span>
                            <span className="text-xs text-muted-foreground">
                                {subject.code} · {subject.options.length}{' '}
                                {subject.options.length === 1 ? 'turma' : 'turmas'} ·{' '}
                                {subject.required ? 'incluir sempre' : 'incluir se couber'}
                            </span>
                        </label>
                    </div>
                ))}
            </fieldset>
            <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Não posso ir</legend>
                <div className="flex flex-wrap gap-2">
                    {WORKDAYS.map((day) => (
                        <label key={day} className="flex items-center gap-1 text-sm">
                            <Checkbox
                                checked={blocked.includes(day)}
                                onCheckedChange={() => setBlocked(toggle(blocked, day))}
                                aria-label={`Não posso ir ${WEEKDAYS_SHORT[day]}`}
                            />
                            {WEEKDAYS_SHORT[day]}
                        </label>
                    ))}
                </div>
            </fieldset>
            <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Evitar turnos</legend>
                <div className="flex flex-wrap gap-3">
                    {SHIFTS.map((shift) => (
                        <label key={shift} className="flex items-center gap-1 text-sm">
                            <Checkbox
                                checked={avoid.includes(shift)}
                                onCheckedChange={() => setAvoid(toggle(avoid, shift))}
                                aria-label={`Evitar ${SHIFT_LABELS[shift]}`}
                            />
                            {SHIFT_LABELS[shift]}
                        </label>
                    ))}
                </div>
            </fieldset>
            <div className="flex items-start gap-2 text-sm">
                <Checkbox
                    id={`${id}-strict`}
                    aria-label="Exigir requisitos confirmados neste aparelho"
                    checked={strict}
                    onCheckedChange={(checked) => setStrict(checked)}
                />
                <label htmlFor={`${id}-strict`}>
                    Exigir requisitos confirmados neste aparelho
                    <span className="mt-1 block text-xs text-muted-foreground">
                        Use apenas conclusões do histórico e marcações manuais. Não considera
                        aprovações futuras.
                    </span>
                </label>
            </div>
            <fieldset className="flex flex-col gap-3">
                <legend className="text-sm font-medium">Prioridades da sugestão</legend>
                <div className="grid grid-cols-1 gap-3 desk:grid-cols-2">
                    {CRITERIA.map(([key, label]) => (
                        <div key={key} className="flex flex-col gap-1.5 text-sm">
                            <label htmlFor={`${id}-${key}`}>{label}</label>
                            <Select
                                value={weights[key]}
                                onValueChange={(value) => {
                                    if (value != null) setWeights({ ...weights, [key]: value });
                                }}
                                items={WEIGHT_LABELS}
                            >
                                <SelectTrigger id={`${id}-${key}`} className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {([0, 1, 2, 3] as const).map((weight) => (
                                        <SelectItem key={weight} value={weight}>
                                            {WEIGHT_LABELS[weight]}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    ))}
                </div>
            </fieldset>
            <Button onClick={run} disabled={busy} className="self-start">
                <Sparkles aria-hidden="true" />
                {busy ? 'Calculando grades...' : 'Sugerir grades'}
            </Button>
            {failed && (
                <p role="alert" className="text-sm text-destructive">
                    {outcome.offline
                        ? 'O simulador não terminou de baixar. Confira a internet e tente de novo.'
                        : 'Não foi possível calcular. Tente novamente com menos opções.'}
                </p>
            )}
            {result && <Suggestions result={result} planCount={plans.length} />}
        </section>
    );
}

function Suggestions({ result, planCount }: { result: Result; planCount: number }) {
    if (result.impossible.length)
        return (
            <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm">
                <p className="font-semibold">Não existe grade com essas matérias obrigatórias:</p>
                <ul className="list-disc pl-5">
                    {result.impossible.map((entry) => (
                        <li key={entry.code}>
                            {entry.name} ({entry.code}): {entry.reason}
                        </li>
                    ))}
                </ul>
                <p className="mt-1 text-muted-foreground">
                    Marque uma delas como opcional, adicione outra turma ou libere um dia.
                </p>
            </div>
        );
    if (result.suggestions.length === 0)
        return (
            <output className="text-sm text-muted-foreground">
                Nenhuma combinação encontrada com os limites escolhidos. Confira correquisitos,
                carga máxima e horários, ou adicione outras turmas.
                {result.truncated &&
                    ' A busca atingiu o limite de cálculo; pode haver outras combinações.'}
            </output>
        );
    return (
        <div className="flex flex-col gap-3">
            {result.truncated && (
                <p className="text-xs text-muted-foreground">
                    Há muitas combinações: mostrei as melhores que deu para conferir rápido.
                </p>
            )}
            {result.suggestions.map((suggestion, index) => (
                <article
                    key={suggestion.items.map((item) => `${item.code}-${item.number}`).join('|')}
                    className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3"
                >
                    <h3 className="text-sm font-semibold">Opção {index + 1}</h3>
                    <ul className="text-xs text-muted-foreground">
                        {suggestion.reasons.map((reason) => (
                            <li key={reason}>• {reason}</li>
                        ))}
                    </ul>
                    <ul className="flex flex-col gap-1 text-sm">
                        {suggestion.items.map((item) => (
                            <li key={`${item.code}-${item.number}`}>
                                {item.name} · turma {item.number}{' '}
                                <span className="text-muted-foreground">
                                    {describeSchedule(item.schedule) ?? 'horário a definir'}
                                </span>
                            </li>
                        ))}
                    </ul>
                    {suggestion.left.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                            Ficaram de fora:{' '}
                            {suggestion.left.map((e) => `${e.name} (${e.reason})`).join('; ')}.
                        </p>
                    )}
                    <Button
                        size="sm"
                        variant="outline"
                        className="self-start"
                        disabled={planCount >= MAX_PLANS}
                        onClick={() => {
                            if (createPlan()) plannedSchedule.set(suggestion.items);
                        }}
                    >
                        {planCount >= MAX_PLANS ? 'Limite de grades' : 'Usar esta grade'}
                    </Button>
                </article>
            ))}
        </div>
    );
}
