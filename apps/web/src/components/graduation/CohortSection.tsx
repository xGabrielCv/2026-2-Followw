import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';

import { ErrorCard } from '#/components/ErrorState';
import { type Ready, hours, Note, plural } from '#/components/graduation/Sections';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { LoadingText } from '#/components/LoadingText';
import { Card } from '#/components/ui/card';
import { cohortSummary, inconsistent, paceVersusFlow, semestersBetween } from '#/lib/cohort';
import { difference, insights } from '#/lib/comparison';
import { progressOf } from '#/lib/graduation-plan';
import { cn } from '#/lib/shadcn';
import { comparisonQueryOptions } from '#/queries/comparison';
import {
    courseIndicatorsQueryOptions,
    formatIndicatorNumber,
    formatIndicatorPercent
} from '#/queries/indicators';

const pct = (value: number | null | undefined) =>
    value == null ? '—' : `${value.toLocaleString('pt-BR')}%`;

function Stat({
    label,
    value,
    hint,
    tone
}: {
    label: string;
    value: string;
    hint?: string;
    tone?: string;
}) {
    return (
        <Card size="sm" className="gap-0.5 p-3">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className={cn('text-2xl font-semibold tabular-nums', tone)}>{value}</span>
            {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </Card>
    );
}

function Bar({ label, percent, tone }: { label: string; percent: number; tone?: string }) {
    return (
        <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-muted-foreground">
                <span>{label}</span>
                <span className="tabular-nums">{percent}%</span>
            </div>
            <progress
                className={cn('h-2 w-full overflow-hidden rounded-full accent-primary', tone)}
                value={percent}
                max={100}
                aria-label={label}
            />
        </div>
    );
}

/** Quem entrou no mesmo semestre que você: ritmo contra o fluxo e os números públicos do curso. */
export function CohortSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const courseId = data.user.course?.id;
    const entry = data.user.entry_semester ?? null;
    const comparison = useQuery({
        ...comparisonQueryOptions(courseId),
        enabled: Boolean(courseId)
    });
    const indicators = useQuery({
        ...courseIndicatorsQueryOptions(courseId ?? 0),
        enabled: Boolean(courseId)
    });

    const progress = useMemo(() => progressOf(model, state), [model, state]);
    const ideal = Math.max(0, ...model.subjects.map((subject) => subject.period));
    const elapsed = entry ? semestersBetween(entry, data.semester) : 0;
    const pace = paceVersusFlow(progress.hoursDone, progress.hoursTotal, elapsed, ideal);
    const cohort = useMemo(
        () => cohortSummary(entry, indicators.data?.historical_metrics ?? []),
        [entry, indicators.data]
    );
    const result = useMemo(
        () =>
            comparison.data && data.history
                ? insights(data.history, comparison.data, 'course')
                : null,
        [comparison.data, data.history]
    );
    const expectedPercent =
        progress.hoursTotal > 0
            ? Math.floor(((pace?.expectedHours ?? 0) * 100) / progress.hoursTotal)
            : 0;
    const versus = difference(result?.myRate ?? null, result?.sameSubjectsRate ?? null);

    return (
        <div className="flex flex-col gap-3">
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-sm ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p className="text-muted-foreground">
                    Tudo é calculado <strong>neste aparelho</strong> com números públicos do curso.
                    Seu histórico não é enviado e ninguém vê a sua posição.
                </p>
            </Card>

            <div className="grid grid-cols-3 gap-2">
                <Stat label="Entrada" value={entry ?? '—'} />
                <Stat label="Semestres" value={String(elapsed)} hint="desde a entrada" />
                <Stat label="Fluxo" value={String(ideal)} hint="semestres ideais" />
            </div>

            <Card className="gap-3 px-4" aria-live="polite">
                <h2 className="text-sm font-semibold">Você e o fluxo do curso</h2>
                {pace ? (
                    <>
                        <p className="text-sm">
                            {pace.status === 'no-ritmo' ? (
                                <>
                                    Você está <strong>no ritmo</strong> de quem segue o fluxo à
                                    risca.
                                </>
                            ) : pace.status === 'na-frente' ? (
                                <>
                                    Você está <strong className="text-success">à frente</strong>:{' '}
                                    {hours(pace.deltaHours)} a mais do que o fluxo espera
                                    {pace.deltaSubjects > 0 &&
                                        ` (cerca de ${plural(pace.deltaSubjects, 'matéria', 'matérias')})`}
                                    .
                                </>
                            ) : (
                                <>
                                    Você está <strong className="text-destructive">atrás</strong>:{' '}
                                    {hours(Math.abs(pace.deltaHours))} a menos do que o fluxo espera
                                    {pace.deltaSubjects < 0 &&
                                        ` (cerca de ${plural(Math.abs(pace.deltaSubjects), 'matéria', 'matérias')})`}
                                    .
                                </>
                            )}
                        </p>
                        <Bar label="Você" percent={progress.percent} />
                        <Bar
                            label="Esperado pelo fluxo"
                            percent={expectedPercent}
                            tone="accent-muted-foreground"
                        />
                        <Note>
                            Considera as obrigatórias do fluxo: {hours(progress.hoursDone)}{' '}
                            concluídas de {hours(progress.hoursTotal)}. Trancamentos e semestres sem
                            cursar contam como tempo passado.
                        </Note>
                    </>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        Faltam dados do fluxo para comparar o seu ritmo.
                    </p>
                )}
            </Card>

            <Card className="gap-2 px-4">
                <h2 className="text-sm font-semibold">Seu desempenho nas matérias</h2>
                {comparison.isPending ? (
                    <LoadingText>Buscando as médias do curso...</LoadingText>
                ) : result && result.myRate !== null ? (
                    <>
                        <div className="grid grid-cols-2 gap-2">
                            <Stat
                                label="Sua aprovação"
                                value={pct(result.myRate)}
                                tone="text-primary"
                            />
                            <Stat
                                label="Média da galera nas mesmas matérias"
                                value={pct(result.sameSubjectsRate)}
                                hint={`${result.covered} matérias com dados`}
                            />
                        </div>
                        {versus && <p className="text-sm">Você está {versus}.</p>}
                    </>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        Ainda não há índices públicos suficientes para as suas matérias.
                    </p>
                )}
            </Card>

            <Card className="gap-3 px-4">
                <h2 className="text-sm font-semibold">
                    O seu curso desde {cohort?.entryYear ?? 'que você entrou'}
                </h2>
                {indicators.isPending ? (
                    <LoadingText>Buscando os números do curso...</LoadingText>
                ) : indicators.isError ? (
                    <ErrorCard
                        message="Não foi possível carregar os números do curso."
                        onRetry={() => indicators.refetch()}
                    />
                ) : cohort && cohort.rows.length > 0 ? (
                    <>
                        <div className="grid grid-cols-2 gap-2">
                            <Stat
                                label={`Entraram em ${cohort.entryYear}`}
                                value={formatIndicatorNumber(cohort.entryRow?.ingressantes)}
                                hint={
                                    cohort.entryInconsistent
                                        ? 'números inconsistentes na fonte'
                                        : 'ingressantes do ano'
                                }
                            />
                            <Stat
                                label="Se formaram desde então"
                                value={formatIndicatorNumber(cohort.graduatesSince)}
                                hint="todas as turmas somadas"
                            />
                            <Stat
                                label="Formados por 100 ingressantes"
                                value={formatIndicatorPercent(cohort.latest?.taxa_sucesso)}
                                hint={`em ${cohort.latest?.ano}`}
                                tone="text-success"
                            />
                            <Stat
                                label="Taxa de evasão"
                                value={formatIndicatorPercent(cohort.latest?.taxa_evasao)}
                                hint={`em ${cohort.latest?.ano}`}
                                tone="text-destructive"
                            />
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm tabular-nums">
                                <caption className="sr-only">Números do curso por ano</caption>
                                <thead>
                                    <tr className="text-left text-xs text-muted-foreground">
                                        <th className="py-1 pr-2 font-medium">Ano</th>
                                        <th className="py-1 pr-2 font-medium">Ingress.</th>
                                        <th className="py-1 pr-2 font-medium">Formados</th>
                                        <th className="py-1 pr-2 font-medium">Trancados</th>
                                        <th className="py-1 font-medium">Desvinc.</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {cohort.rows.map((row) => (
                                        <tr
                                            key={row.ano}
                                            className={cn(
                                                row.ano === cohort.entryYear && 'bg-primary/5'
                                            )}
                                        >
                                            <th
                                                scope="row"
                                                className="py-1.5 pr-2 text-left font-medium"
                                            >
                                                {row.ano}
                                            </th>
                                            {inconsistent(row) ? (
                                                <td
                                                    colSpan={4}
                                                    className="py-1.5 text-xs text-muted-foreground"
                                                >
                                                    números inconsistentes na fonte
                                                </td>
                                            ) : (
                                                <>
                                                    <td className="py-1.5 pr-2">
                                                        {formatIndicatorNumber(row.ingressantes)}
                                                    </td>
                                                    <td className="py-1.5 pr-2">
                                                        {formatIndicatorNumber(row.concluintes)}
                                                    </td>
                                                    <td className="py-1.5 pr-2">
                                                        {formatIndicatorNumber(row.trancados)}
                                                    </td>
                                                    <td className="py-1.5">
                                                        {formatIndicatorNumber(row.desvinculados)}
                                                    </td>
                                                </>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {cohort.rows.some(inconsistent) && (
                            <Note>
                                Alguns anos vêm da fonte (DPO/UnB, reunidos pelo Tamburetei) com
                                números que não fecham, como poucos ingressantes para centenas de
                                matriculados. Esses anos ficam de fora das somas. A base vai até{' '}
                                {cohort.rows.at(-1)?.ano}.
                            </Note>
                        )}
                    </>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        Não há números públicos do curso a partir do seu ano de entrada.
                    </p>
                )}
            </Card>
            <Note>
                Os dados públicos (DPO/UnB) contam o curso ano a ano e não seguem cada turma, por
                isso não dá para dizer quantos colegas estão à sua frente ou atrás: isso exigiria
                enviar dados de cada aluno. A comparação é com o fluxo, com a média da galera e com
                os números do curso.{' '}
                <Link to="/estatisticas" className="font-semibold text-primary">
                    Estatísticas comparadas
                </Link>
            </Note>
        </div>
    );
}

/** A mesma comparação para telas fora do planejamento, com o carregamento do curso incluído. */
export function CohortStandalone() {
    const data = useGraduationData();
    if (data.status === 'login') return <LoginPromptCard />;
    if (data.status === 'loading') return <LoadingText>Carregando o seu curso...</LoadingText>;
    if (data.status === 'error')
        return <ErrorCard message="Não foi possível carregar o seu curso." onRetry={data.retry} />;
    if (data.status === 'unavailable' || !data.user || !data.planning)
        return (
            <p className="text-sm text-muted-foreground">
                A comparação precisa do curso e do semestre de ingresso do seu perfil.{' '}
                <Link to="/perfil" className="font-bold text-primary">
                    Abrir perfil
                </Link>
            </p>
        );
    return <CohortSection data={{ ...data, user: data.user, planning: data.planning }} />;
}
