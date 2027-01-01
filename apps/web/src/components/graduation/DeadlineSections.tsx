import { useMemo, useState } from 'react';

import type { AcademicState, FlowSubject } from '#/lib/curriculum/types';

import { Disclosure } from '#/components/Disclosure';
import { BlockedNote, hours, Note, type Ready } from '#/components/graduation/Sections';
import { TabFilter } from '#/components/TabFilter';
import { Card } from '#/components/ui/card';
import { semestersBetween } from '#/lib/cohort';
import { projectedSemester } from '#/lib/curriculum/statistics';
import {
    forecastText,
    paceFor,
    planFor,
    SCENARIOS,
    subjectStatus,
    totalHours
} from '#/lib/graduation-plan';
import { plural } from '#/lib/plural';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';

type Margin = 'ok' | 'tight' | 'over' | 'done' | 'unknown';

const MARGIN_TEXT: Record<Margin, string> = {
    ok: 'cabe no prazo',
    tight: 'apertado',
    over: 'passa do prazo',
    done: 'já cumprido',
    unknown: 'sem previsão'
};
const MARGIN_TONE: Record<Margin, string> = {
    ok: 'text-success',
    tight: 'text-warning',
    over: 'text-destructive',
    done: 'text-success',
    unknown: 'text-warning'
};

/**
 * Prazo máximo da matriz e a folga de cada ritmo. O prazo vem do cadastro público do SIGAA para a
 * matriz do curso; trancamentos, prorrogações e reintegração dependem de regras da UnB que aqui
 * não entram, por isso a conta é só uma referência.
 */
export function DeadlineSection({ data }: { data: Ready }) {
    const { min_semesters: standard, max_semesters: limit, entry_semester: entry } = data.user;
    const [failed, setFailed] = useState('0');
    const used = entry ? semestersBetween(entry, data.semester) + 1 : null;
    const left = limit !== null && limit !== undefined && used !== null ? limit - used : null;
    const rows = useMemo(
        () =>
            SCENARIOS.map((item) => {
                const plan = planFor(data.planning.model, data.planning.state, item.scenario);
                // cada semestre extra representa reprovar e refazer: soma ao que falta
                const remaining = plan.remainingSemesters + Number(failed);
                const margin = left === null ? null : left - remaining;
                const blocked = plan.blocked.length > 0 || plan.optionalLeft > 0;
                const kind: Margin =
                    remaining === 0
                        ? blocked
                            ? 'unknown'
                            : 'done'
                        : margin === null || margin >= 2
                          ? 'ok'
                          : margin >= 0
                            ? 'tight'
                            : 'over';
                return {
                    id: item.id,
                    label: item.label,
                    remaining,
                    margin,
                    kind,
                    last: forecastText({
                        lastSemester:
                            remaining > 0 ? projectedSemester(data.semester, remaining) : null,
                        blocked: plan.blocked,
                        optionalLeft: plan.optionalLeft
                    })
                };
            }),
        [data.planning, data.semester, left, failed]
    );
    const reference = useMemo(
        () => planFor(data.planning.model, data.planning.state, SCENARIOS[1].scenario),
        [data.planning]
    );
    const minimum = useMemo(
        () =>
            left === null
                ? null
                : (paceFor(data.planning.model, data.planning.state, left - Number(failed), {
                      limit: 10
                  })?.maxSubjects ?? null),
        [data.planning, left, failed]
    );

    if (limit === null || limit === undefined || used === null)
        return (
            <Note>
                A matriz do seu curso não traz prazo máximo no cadastro público, então não dá para
                calcular a folga. Confira o prazo no SIGAA ou com a coordenação.
            </Note>
        );
    const share = Math.min(100, Math.round((used / limit) * 100));
    const standardShare = standard ? Math.min(100, Math.round((standard / limit) * 100)) : null;
    const lastAllowed = projectedSemester(entry ?? data.semester, limit - 1);
    return (
        <div className="flex flex-col gap-3">
            <Card className="gap-2 p-4">
                <p className="text-sm text-muted-foreground">Semestres desde a entrada, com este</p>
                <p className="text-3xl font-semibold tabular-nums">
                    {used}
                    <span className="text-base font-normal text-muted-foreground"> de {limit}</span>
                </p>
                <div
                    className="relative h-2.5 overflow-hidden rounded-full bg-muted"
                    aria-hidden="true"
                >
                    <div
                        className={cn(
                            'h-full rounded-full',
                            share >= 90
                                ? 'bg-destructive'
                                : share >= 70
                                  ? 'bg-warning'
                                  : 'bg-primary'
                        )}
                        style={{ width: `${share}%` }}
                    />
                    {standardShare !== null && (
                        <div
                            className="absolute inset-y-0 w-0.5 bg-foreground/60"
                            style={{ left: `${standardShare}%` }}
                            aria-hidden="true"
                        />
                    )}
                </div>
                <p className="text-xs text-muted-foreground">
                    {standard
                        ? `A marca é o prazo padrão (${plural(standard, 'semestre', 'semestres')}); `
                        : ''}
                    o último semestre dentro do prazo máximo é {lastAllowed}.{' '}
                    {left !== null && left >= 0
                        ? `Sobram ${plural(left, 'semestre', 'semestres')} depois deste.`
                        : 'O prazo máximo já foi ultrapassado: fale com a coordenação sobre prorrogação.'}
                </p>
            </Card>
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="text-xs text-muted-foreground">
                    Se eu precisar repetir semestres
                </span>
                <select
                    className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
                    value={failed}
                    onChange={(event) => setFailed(event.currentTarget.value)}
                >
                    <option value="0">Sem semestres extras</option>
                    <option value="1">Mais 1 semestre</option>
                    <option value="2">Mais 2 semestres</option>
                    <option value="3">Mais 3 semestres</option>
                </select>
            </label>
            <Card className="gap-1 p-3">
                <h2 className="text-sm font-semibold">Cada ritmo contra o prazo</h2>
                <ul className="divide-y divide-border">
                    {rows.map((row) => (
                        <li key={row.id} className="flex flex-wrap justify-between gap-x-3 py-2">
                            <span className="text-sm">
                                {row.label}
                                <span className="block text-xs text-muted-foreground">
                                    {row.kind === 'done'
                                        ? 'nada a cursar'
                                        : row.kind === 'unknown'
                                          ? 'há matéria fora do plano'
                                          : `${plural(row.remaining, 'semestre', 'semestres')} · forma em ${row.last}`}
                                </span>
                            </span>
                            <span className={cn('text-sm font-medium', MARGIN_TONE[row.kind])}>
                                {MARGIN_TEXT[row.kind]}
                                {row.margin !== null &&
                                    row.kind !== 'done' &&
                                    row.kind !== 'unknown' && (
                                        <span className="block text-xs font-normal text-muted-foreground">
                                            {row.margin >= 0
                                                ? `folga de ${plural(row.margin, 'semestre', 'semestres')}`
                                                : `${plural(-row.margin, 'semestre', 'semestres')} além`}
                                        </span>
                                    )}
                            </span>
                        </li>
                    ))}
                </ul>
            </Card>
            <BlockedNote blocked={reference.blocked} />
            <Card className="gap-1 bg-primary/5 p-3 text-sm ring-primary/20">
                {totalHours(reference) === 0 ? (
                    <p>Nada pendente além do que você está cursando.</p>
                ) : minimum === null ? (
                    <p>
                        Nem com 10 matérias por semestre a conta fecha dentro do prazo: procure a
                        coordenação cedo para planejar prorrogação.
                    </p>
                ) : (
                    <p>
                        Para caber no prazo, o mínimo é{' '}
                        <strong>{plural(minimum, 'matéria', 'matérias')} por semestre</strong>
                        {reference.optionalHours > 0 && ', contando as optativas que faltam'}.
                    </p>
                )}
            </Card>
            <Note>
                O prazo é o da matriz do seu curso no cadastro público do SIGAA. Semestres
                trancados, prorrogações e reintegração seguem regras próprias da UnB e não entram na
                conta: confirme com a coordenação. Tudo é calculado neste aparelho.
            </Note>
        </div>
    );
}

const STATE_TEXT: Record<AcademicState, string> = {
    completed: 'feita',
    enrolled: 'cursando',
    overdue: 'atrasada',
    pending: 'pendente',
    unknown: 'sem informação'
};
const STATE_TONE: Record<AcademicState, string> = {
    completed: 'text-success',
    enrolled: 'text-info',
    overdue: 'text-destructive',
    pending: 'text-muted-foreground',
    unknown: 'text-muted-foreground'
};

function heat(percent: number, hasSubjects: boolean): string {
    if (!hasSubjects) return 'bg-muted/40';
    if (percent >= 100) return 'bg-success/30';
    if (percent >= 67) return 'bg-success/15';
    if (percent >= 34) return 'bg-warning/20';
    if (percent > 0) return 'bg-warning/35';
    return 'bg-destructive/15';
}

type Metric = 'materias' | 'horas';
type Show = 'todos' | 'pendentes' | 'atrasadas' | 'liberadas';
type Which = 'todas' | 'faltam' | 'podeCursar' | 'cursando';
const WHICH_LABELS: Record<Which, string> = {
    todas: 'Todas as matérias',
    faltam: 'Só as que faltam',
    podeCursar: 'Só as que dá para cursar agora',
    cursando: 'Só as que estou cursando'
};

/** Cada período do fluxo como uma célula: quanto dele já foi feito, e o que falta lá dentro. */
export function FlowHeatSection({ data }: { data: Ready }) {
    const [metric, setMetric] = useState<Metric>('materias');
    const [show, setShow] = useState<Show>('todos');
    const [which, setWhich] = useState<Which>('todas');
    const { model, state } = data.planning;
    const periods = useMemo(() => {
        const groups = new Map<number, FlowSubject[]>();
        for (const subject of model.subjects)
            groups.set(subject.period, [...(groups.get(subject.period) ?? []), subject]);
        const weight = (subject: FlowSubject) => (metric === 'horas' ? (subject.hours ?? 0) : 1);
        return [...groups.entries()]
            .toSorted(([a], [b]) => a - b)
            .map(([period, subjects]) => {
                const total = subjects.reduce((sum, subject) => sum + weight(subject), 0);
                const done = subjects
                    .filter((subject) => state(subject) === 'completed')
                    .reduce((sum, subject) => sum + weight(subject), 0);
                const running = subjects
                    .filter((subject) => state(subject) === 'enrolled')
                    .reduce((sum, subject) => sum + weight(subject), 0);
                const open = subjects.filter((subject) => {
                    const current = state(subject);
                    return (
                        current !== 'completed' &&
                        current !== 'enrolled' &&
                        Boolean(subjectStatus(model, state, subject.code)?.canTake)
                    );
                });
                return {
                    period,
                    subjects,
                    total,
                    done,
                    running,
                    percent: total > 0 ? Math.floor((done * 100) / total) : 0,
                    late: subjects.filter((subject) => state(subject) === 'overdue').length,
                    open: open.length
                };
            });
    }, [model, state, metric]);
    const visible = periods.filter((item) =>
        show === 'atrasadas'
            ? item.late > 0
            : show === 'pendentes'
              ? item.done < item.total
              : show === 'liberadas'
                ? item.open > 0
                : true
    );
    const keep = (subject: FlowSubject) => {
        const current = state(subject);
        if (which === 'faltam') return current !== 'completed';
        if (which === 'cursando') return current === 'enrolled';
        if (which === 'podeCursar')
            return (
                current !== 'completed' &&
                current !== 'enrolled' &&
                Boolean(subjectStatus(model, state, subject.code)?.canTake)
            );
        return true;
    };
    const totals = periods.reduce(
        (sum, item) => ({ done: sum.done + item.done, total: sum.total + item.total }),
        { done: 0, total: 0 }
    );
    const closed = periods.filter((item) => item.total > 0 && item.done >= item.total).length;
    const nextToClose = periods.find((item) => item.total > 0 && item.done < item.total);
    const unit =
        metric === 'horas' ? (value: number) => hours(value) : (value: number) => `${value}`;
    const missing = nextToClose ? nextToClose.total - nextToClose.done : 0;
    return (
        <div className="flex flex-col gap-3">
            <TabFilter
                label="Contar por"
                value={metric}
                options={['materias', 'horas']}
                labels={{ materias: 'Matérias', horas: 'Horas' }}
                onChange={setMetric}
            />
            <TabFilter
                label="Mostrar"
                value={show}
                options={['todos', 'pendentes', 'atrasadas', 'liberadas']}
                labels={{
                    todos: 'Todos os períodos',
                    pendentes: 'Só com pendências',
                    atrasadas: 'Só com atrasadas',
                    liberadas: 'Só com matéria liberada'
                }}
                onChange={setShow}
            />
            <TabFilter
                label="Matérias dentro do período"
                value={which}
                options={['todas', 'faltam', 'podeCursar', 'cursando']}
                labels={WHICH_LABELS}
                onChange={setWhich}
            />
            <Card size="sm" className="gap-0.5 p-3 text-sm">
                <span>
                    <strong className="tabular-nums">
                        {totals.total > 0 ? Math.floor((totals.done * 100) / totals.total) : 0}%
                    </strong>{' '}
                    do fluxo obrigatório feito ({unit(totals.done)} de {unit(totals.total)}
                    {metric === 'horas' ? '' : ' matérias'}).
                </span>
                <span className="text-xs text-muted-foreground">
                    {plural(closed, 'período fechado', 'períodos fechados')} de {periods.length}
                    {nextToClose
                        ? ` · o próximo a fechar é o ${nextToClose.period}º (${missing === 1 ? 'falta' : 'faltam'} ${unit(missing)})`
                        : ' · todos fechados'}
                </span>
            </Card>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6" aria-hidden="true">
                {periods.map((item) => (
                    <div
                        key={item.period}
                        className={cn(
                            'flex flex-col items-center rounded-lg p-1.5 text-center',
                            heat(item.percent, item.total > 0)
                        )}
                    >
                        <span className="text-[10px]">{item.period}º</span>
                        <span className="text-sm font-semibold tabular-nums">{item.percent}%</span>
                        {item.late > 0 && (
                            <span className="text-[10px] font-medium text-destructive">
                                {item.late} atras.
                            </span>
                        )}
                    </div>
                ))}
            </div>
            <p className="px-1 text-xs text-muted-foreground">
                Verde: período quase ou totalmente feito. Amarelo: em andamento. Vermelho: ainda não
                começou. Toque num período para ver as matérias; os filtros acima escolhem quais
                períodos e quais matérias aparecem.
            </p>
            {visible.length === 0 && <Note>Nenhum período com esse filtro.</Note>}
            {visible.map((item) => (
                <Disclosure
                    key={item.period}
                    summaryClassName="font-normal"
                    summary={
                        <>
                            <span className="font-medium">{item.period}º período</span>
                            <span className="block text-xs text-muted-foreground">
                                {unit(item.done)} de {unit(item.total)}{' '}
                                {metric === 'horas' ? '' : 'matérias '}
                                feitas
                                {item.running > 0 ? ` · ${unit(item.running)} cursando` : ''}
                                {item.late > 0
                                    ? ` · ${plural(item.late, 'atrasada', 'atrasadas')}`
                                    : ''}
                                {item.open > 0
                                    ? ` · ${item.open} liberada${item.open > 1 ? 's' : ''}`
                                    : ''}
                            </span>
                        </>
                    }
                >
                    {item.subjects.filter(keep).length === 0 && (
                        <p className="mt-2 text-xs text-muted-foreground">
                            Nenhuma matéria deste período com o filtro escolhido.
                        </p>
                    )}
                    <ul className="mt-2 divide-y divide-border">
                        {item.subjects
                            .filter(keep)
                            .toSorted((a, b) => a.name.localeCompare(b.name))
                            .map((subject) => {
                                const current = state(subject);
                                const status = subjectStatus(model, state, subject.code);
                                return (
                                    <li
                                        key={subject.code}
                                        className="flex flex-wrap justify-between gap-x-2 py-1.5 text-sm"
                                    >
                                        <span className="min-w-0 wrap-anywhere">
                                            {titleCase(subject.name)}
                                            <span className="block text-xs text-muted-foreground">
                                                {subject.code}
                                                {subject.hours ? ` · ${hours(subject.hours)}` : ''}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-right text-xs">
                                            <span
                                                className={cn('font-medium', STATE_TONE[current])}
                                            >
                                                {STATE_TEXT[current]}
                                            </span>
                                            {current !== 'completed' && current !== 'enrolled' && (
                                                <span className="block text-muted-foreground">
                                                    {status?.canTake
                                                        ? 'pode cursar agora'
                                                        : 'falta pré-requisito'}
                                                </span>
                                            )}
                                        </span>
                                    </li>
                                );
                            })}
                    </ul>
                </Disclosure>
            ))}
        </div>
    );
}
