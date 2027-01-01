import { Link } from '@tanstack/react-router';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { GraduationData } from '#/components/graduation/useGraduationData';
import type { GraduationPlan, Scenario } from '#/lib/curriculum/graduation';
import type { AcademicState, FlowSubject } from '#/lib/curriculum/types';
import type { UserProfile } from '#/queries/me';

import { OfferedAs } from '#/components/curriculum/OfferedAs';
import { Disclosure } from '#/components/Disclosure';
import { ListCard } from '#/components/ListCard';
import { TabFilter } from '#/components/TabFilter';
import { buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { groupBy } from '#/lib/curriculum/graph';
import { projectedSemester } from '#/lib/curriculum/statistics';
import {
    availableNow,
    failureImpact,
    fastestScenario,
    forecast,
    forecastText,
    missingChain,
    outsideRequirements,
    termOf,
    paceFor,
    planFor,
    progressOf,
    requirements,
    SCENARIOS,
    subjectStatus,
    termHours,
    termSubjects,
    totalHours,
    unlockedByEnrolled
} from '#/lib/graduation-plan';
import { plural } from '#/lib/plural';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';

export type Ready = GraduationData & {
    planning: NonNullable<GraduationData['planning']>;
    user: UserProfile;
};

export const hours = (value: number) => `${value.toLocaleString('pt-BR')}h`;
export const name = (subject: FlowSubject) => titleCase(subject.name);
export const fold = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const perSemester = (plan: GraduationPlan) =>
    plan.remainingSemesters > 0 ? Math.ceil(totalHours(plan) / plan.remainingSemesters) : 0;
export const PENDING = new Set<AcademicState>(['pending', 'overdue', 'unknown']);

/** O que a data cobre e o que não cobre. */
export function disclaimer({ planning }: Pick<Ready, 'planning'>): string {
    const electives =
        planning.state.optional === undefined
            ? 'As optativas ficam fora da conta, porque o SIGAA não informou quantas horas faltam.'
            : 'As optativas que faltam no SIGAA entram no espaço que sobra em cada semestre, contadas como matérias de 60h.';
    return `Estimativa por regras: as obrigatórias seguem os pré-requisitos e correquisitos do fluxo. ${electives} Não confirma oferta, vagas nem complementares. Confira sempre no SIGAA.`;
}

/** "2 obrigatórias (120h) e 1.260h de optativas" */
export function loadText({
    subjects,
    hours: mandatory,
    optional
}: Pick<ReturnType<typeof forecast>, 'subjects' | 'hours' | 'optional'>): string {
    const electives = optional > 0 ? `${hours(optional)} de optativas` : '';
    if (subjects === 0) return electives;
    const required = `${plural(subjects, 'obrigatória', 'obrigatórias')} (${hours(mandatory)})`;
    return electives ? `${required} e ${electives}` : required;
}

export function IdealBanner({ children }: { children: React.ReactNode }) {
    return <p className="rounded-xl bg-primary/10 p-3 text-sm">{children}</p>;
}

export function Note({ children }: { children: React.ReactNode }) {
    return <p className="px-1 text-xs text-muted-foreground">{children}</p>;
}

export function FlowLink({
    data,
    to,
    label
}: {
    data: Ready;
    to: 'fluxo' | 'estatisticas';
    label: string;
}) {
    const id = data.user.course?.id;
    if (id == null) return null;
    const className = 'self-start px-1 text-sm font-semibold text-primary hover:underline';
    return to === 'fluxo' ? (
        <Link to="/cursos/$id" params={{ id }} className={className}>
            {label}
        </Link>
    ) : (
        <Link to="/cursos/$id/estatisticas" params={{ id }} className={className}>
            {label}
        </Link>
    );
}

/** O que ficou fora do plano e por quê. Sem isso, a data pareceria cobrir tudo. */
export function BlockedNote({ blocked }: { blocked: GraduationPlan['blocked'] }) {
    if (blocked.length === 0) return null;
    const byReason = groupBy(blocked.map((entry) => [entry.reason, entry] as const));
    return (
        <div role="note" className="rounded-xl bg-warning/10 p-3 text-sm">
            <p className="font-medium">
                {plural(blocked.length, 'matéria ficou', 'matérias ficaram')} fora deste plano, e a
                data não conta com {blocked.length === 1 ? 'ela' : 'elas'}:
            </p>
            {[...byReason.entries()].map(([reason, entries]) => (
                <p key={reason} className="mt-1 text-xs wrap-anywhere text-muted-foreground">
                    {entries.map((entry) => `${titleCase(entry.name)} (${entry.code})`).join(', ')}:{' '}
                    {reason}.
                </p>
            ))}
        </div>
    );
}

function ElectivesLabel({ count }: { count: number }) {
    return (
        <span className="min-w-0 text-muted-foreground">
            {plural(count, 'optativa', 'optativas')} à sua escolha
        </span>
    );
}

export function TermList({ plan, current }: { plan: GraduationPlan; current: string }) {
    if (plan.terms.length === 0)
        return plan.blocked.length > 0 ? (
            <BlockedNote blocked={plan.blocked} />
        ) : (
            <Note>Não há matérias pendentes no plano.</Note>
        );
    return (
        <>
            <BlockedNote blocked={plan.blocked} />
            <ol className="flex flex-col gap-2" aria-label="Semestres do plano">
                {plan.terms.map((term) => (
                    <li key={term.index}>
                        <Card size="sm" className="gap-1">
                            <div className="flex items-baseline justify-between px-3 pt-1">
                                <h3 className="text-sm font-semibold">
                                    {projectedSemester(current, term.index)}
                                </h3>
                                <span className="text-xs text-muted-foreground">
                                    {plural(termSubjects(term), 'matéria', 'matérias')} ·{' '}
                                    {hours(termHours(term))}
                                </span>
                            </div>
                            <ul className="divide-y divide-border px-3 text-sm">
                                {term.subjects.map((subject) => (
                                    <li
                                        key={subject.code}
                                        className="flex justify-between gap-2 py-1.5"
                                    >
                                        <span className="min-w-0 wrap-anywhere">
                                            {name(subject)}
                                            <OfferedAs subject={subject} />
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {subject.code}
                                        </span>
                                    </li>
                                ))}
                                {term.failed.map((subject) => (
                                    <li
                                        key={subject.code}
                                        className="flex justify-between gap-2 py-1.5"
                                    >
                                        <span className="min-w-0 wrap-anywhere">
                                            {name(subject)}
                                        </span>
                                        <span className="shrink-0 text-xs text-destructive">
                                            reprova (simulação)
                                        </span>
                                    </li>
                                ))}
                                {term.optional.subjects > 0 && (
                                    <li className="flex justify-between gap-2 py-1.5">
                                        <ElectivesLabel count={term.optional.subjects} />
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {hours(term.optional.hours)}
                                        </span>
                                    </li>
                                )}
                            </ul>
                        </Card>
                    </li>
                ))}
            </ol>
        </>
    );
}

export function Headline({ plan, current }: { plan: GraduationPlan; current: string }) {
    const result = forecast(plan, current);
    return (
        <Card className="gap-1 px-4">
            <p className="text-xs text-muted-foreground">Previsão de formatura</p>
            <p className="text-3xl font-semibold tracking-tight text-primary tabular-nums">
                {forecastText(result, 'Sem pendências')}
            </p>
            <p className="text-sm text-muted-foreground">
                {result.blocked.length > 0
                    ? `${plural(result.subjects - result.blocked.length, 'matéria coube', 'matérias couberam')} no plano e ${plural(result.blocked.length, 'ficou', 'ficaram')} de fora. Veja quais abaixo.`
                    : result.lastSemester
                      ? `${plural(result.semesters, 'semestre', 'semestres')} a partir de ${projectedSemester(current, 1)} · ${loadText(result)}`
                      : 'Obrigatórias e optativas já estão cumpridas ou em curso.'}
            </p>
        </Card>
    );
}

const HOUR_LIMITS = [
    { value: '', label: 'Sem limite de horas' },
    { value: '300', label: 'Até 300h' },
    { value: '360', label: 'Até 360h' },
    { value: '420', label: 'Até 420h' },
    { value: '480', label: 'Até 480h' }
];

const field = 'h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm';

/** "E se eu reprovar?": escolhe matérias que podem reprovar neste semestre e mostra o efeito. */
export function FailureChooser({
    data,
    value,
    onChange,
    scenario
}: {
    data: Ready;
    value: string[];
    onChange: (next: string[]) => void;
    scenario: Scenario;
}) {
    const { model, state } = data.planning;
    const options = useMemo(
        () =>
            model.subjects
                .filter((subject) => state(subject) !== 'completed')
                .toSorted(
                    (a, b) =>
                        Number(state(b) === 'enrolled') - Number(state(a) === 'enrolled') ||
                        a.period - b.period ||
                        a.name.localeCompare(b.name)
                ),
        [model, state]
    );
    const impact = useMemo(
        () =>
            value.length > 0
                ? failureImpact(model, state, value, data.semester, {
                      ...scenario,
                      failures: []
                  })
                : null,
        [model, state, value, data.semester, scenario]
    );
    const available = options.filter((subject) => !value.includes(subject.code));
    return (
        <Disclosure
            className="shadow-card"
            summary={
                <>
                    E se eu reprovar em alguma matéria?
                    {value.length > 0 && (
                        <span className="ml-1 text-xs font-normal text-warning">
                            ({plural(value.length, 'simulada', 'simuladas')})
                        </span>
                    )}
                </>
            }
        >
            <div className="mt-3 flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">
                    Escolha matérias em que teme reprovar. Cada uma gasta o semestre e volta ao
                    plano, e os números acima já consideram isso.
                </p>
                <select
                    className={field}
                    aria-label="Adicionar matéria que posso reprovar"
                    value=""
                    onChange={(event) => {
                        const code = event.currentTarget.value;
                        if (code) onChange([...value, code]);
                    }}
                >
                    <option value="">Adicionar uma matéria...</option>
                    {available.slice(0, 60).map((subject) => (
                        <option key={subject.code} value={subject.code}>
                            {name(subject)}
                            {state(subject) === 'enrolled'
                                ? ' (em curso)'
                                : ` · ${subject.period}º`}
                        </option>
                    ))}
                </select>
                {value.length > 0 && (
                    <ul
                        className="flex flex-wrap gap-1.5"
                        aria-label="Matérias simuladas como reprovadas"
                    >
                        {value.map((code) => {
                            const subject = model.subjects.find((item) => item.code === code);
                            return (
                                <li key={code}>
                                    <button
                                        type="button"
                                        className="rounded-full bg-warning/10 px-2.5 py-1 text-xs text-warning"
                                        aria-label={`Remover ${subject ? name(subject) : code}`}
                                        onClick={() =>
                                            onChange(value.filter((item) => item !== code))
                                        }
                                    >
                                        {subject ? name(subject) : code} ×
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {impact && (
                    <p className="rounded-xl bg-warning/10 p-3 text-xs">
                        {impact.extraSemesters > 0
                            ? `Reprovando, a formatura passa de ${forecastText(impact.before, 'agora')} para ${forecastText(impact.after, 'agora')}: ${plural(impact.extraSemesters, 'semestre a mais', 'semestres a mais')}.`
                            : 'Reprovando nessas matérias, o semestre de formatura não muda neste ritmo.'}
                    </p>
                )}
            </div>
        </Disclosure>
    );
}

export function ForecastSection({ data }: { data: Ready }) {
    const [id, setId] = useState('normal');
    const [custom, setCustom] = useState('6');
    const [customHours, setCustomHours] = useState('');
    const [failures, setFailures] = useState<string[]>([]);
    const isCustom = id === 'custom';
    const scenario = useMemo(() => {
        const base = isCustom
            ? {
                  id: 'custom',
                  label: 'Personalizado',
                  scenario: {
                      maxSubjects: Number(custom),
                      maxHours: customHours ? Number(customHours) : null,
                      failures: []
                  }
              }
            : (SCENARIOS.find((item) => item.id === id) ?? SCENARIOS[1]);
        return { ...base, scenario: { ...base.scenario, failures } };
    }, [isCustom, custom, customHours, id, failures]);
    const plan = useMemo(
        () => planFor(data.planning.model, data.planning.state, scenario.scenario),
        [data.planning, scenario]
    );
    const comparison = useMemo(
        () =>
            SCENARIOS.map((item) => ({
                id: item.id,
                label: item.label,
                last: forecastText(
                    forecast(
                        planFor(data.planning.model, data.planning.state, {
                            ...item.scenario,
                            failures
                        }),
                        data.semester
                    )
                )
            })),
        [data.planning, data.semester, failures]
    );
    return (
        <div className="flex flex-col gap-3">
            <TabFilter
                label="Ritmo"
                value={id}
                options={[...SCENARIOS.map((item) => item.id), 'custom']}
                labels={{
                    ...Object.fromEntries(SCENARIOS.map((item) => [item.id, item.label])),
                    custom: 'Personalizado'
                }}
                onChange={setId}
            />
            {isCustom && (
                <div className="grid grid-cols-2 gap-3 px-1 text-sm">
                    <label className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Matérias por semestre</span>
                        <select
                            className={field}
                            value={custom}
                            onChange={(event) => setCustom(event.currentTarget.value)}
                        >
                            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => (
                                <option key={count} value={count}>
                                    {count} matérias
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Limite de horas</span>
                        <select
                            className={field}
                            value={customHours}
                            onChange={(event) => setCustomHours(event.currentTarget.value)}
                        >
                            {HOUR_LIMITS.map((item) => (
                                <option key={item.value} value={item.value}>
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
            )}
            <Headline plan={plan} current={data.semester} />
            <FailureChooser
                data={data}
                value={failures}
                onChange={setFailures}
                scenario={scenario.scenario}
            />
            <div className="grid grid-cols-3 gap-2 text-center">
                {[
                    { label: 'Obrigatórias', value: hours(plan.remainingHours) },
                    { label: 'Optativas', value: hours(plan.optionalHours) },
                    {
                        label: 'Por semestre',
                        value: plan.remainingSemesters > 0 ? hours(perSemester(plan)) : '—'
                    }
                ].map((item) => (
                    <Card key={item.label} size="sm" className="gap-0 p-2">
                        <span className="text-xs text-muted-foreground">{item.label}</span>
                        <span className="text-base font-semibold tabular-nums">{item.value}</span>
                    </Card>
                ))}
            </div>
            <Card size="sm" className="gap-1">
                <h2 className="px-3 pt-1 text-sm font-semibold">Comparando os ritmos</h2>
                <ul className="divide-y divide-border px-3 text-sm">
                    {comparison.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2 py-1.5">
                            <span>{item.label}</span>
                            <span className="text-muted-foreground tabular-nums">{item.last}</span>
                        </li>
                    ))}
                </ul>
            </Card>
            <TermList plan={plan} current={data.semester} />
            <Note>{disclaimer(data)}</Note>
            <FlowLink
                data={data}
                to="estatisticas"
                label="Planejador completo, com reprovações e disciplinas extras"
            />
        </div>
    );
}

export function FastestSection({ data }: { data: Ready }) {
    const [limit, setLimit] = useState('curso');
    const [failures, setFailures] = useState<string[]>([]);
    const courseMax = data.user.period_max_workload;
    const max = limit === 'curso' ? courseMax : limit === '' ? null : Number(limit);
    const fast = useMemo(
        () =>
            planFor(data.planning.model, data.planning.state, {
                ...fastestScenario(max),
                failures
            }),
        [data.planning, max, failures]
    );
    const normal = useMemo(
        () =>
            planFor(data.planning.model, data.planning.state, {
                ...SCENARIOS[1].scenario,
                failures
            }),
        [data.planning, failures]
    );
    const saved = normal.remainingSemesters - fast.remainingSemesters;
    return (
        <div className="flex flex-col gap-3">
            <IdealBanner>
                Esta é a <strong>trajetória ideal</strong>: a mais curta que as regras do fluxo
                permitem. Ela só é possível se as turmas, os horários e as vagas de cada semestre
                deixarem você cursar tudo o que está planejado.
            </IdealBanner>
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="text-xs text-muted-foreground">Máximo por semestre</span>
                <select
                    className={field}
                    value={limit}
                    onChange={(event) => setLimit(event.currentTarget.value)}
                >
                    <option value="curso">
                        {courseMax ? `Limite do curso (${hours(courseMax)})` : 'Limite do curso'}
                    </option>
                    {HOUR_LIMITS.map((item) => (
                        <option key={item.value} value={item.value}>
                            {item.label}
                        </option>
                    ))}
                </select>
            </label>
            <Headline plan={fast} current={data.semester} />
            <FailureChooser
                data={data}
                value={failures}
                onChange={setFailures}
                scenario={fastestScenario(max)}
            />
            <p className="rounded-xl bg-primary/10 p-3 text-sm">
                {saved > 0
                    ? `Pegando sempre o máximo permitido${max ? ` (até ${hours(max)} por semestre)` : ''} e priorizando as matérias que destravam outras, você economiza ${plural(saved, 'semestre', 'semestres')} em relação ao ritmo normal.`
                    : 'O ritmo normal já é o mais curto possível, pelos pré-requisitos e pela carga que falta.'}
            </p>
            <TermList plan={fast} current={data.semester} />
            <Note>
                As matérias de cada semestre são ordenadas pela maior cadeia de pré-requisitos por
                trás delas. {disclaimer(data)}
            </Note>
        </div>
    );
}

export function NextTermSection({ data }: { data: Ready }) {
    const [count, setCount] = useState('5');
    const plan = useMemo(
        () =>
            planFor(data.planning.model, data.planning.state, {
                maxSubjects: Number(count),
                maxHours: data.user.period_max_workload ?? null,
                failures: []
            }),
        [data.planning, count, data.user.period_max_workload]
    );
    const next = plan.terms[0];
    const others = useMemo(() => {
        const chosen = new Set((next?.subjects ?? []).map((subject) => subject.code));
        return availableNow(data.planning.model, data.planning.state).filter(
            (subject) => !chosen.has(subject.code)
        );
    }, [data.planning, next]);
    return (
        <div className="flex flex-col gap-3">
            <IdealBanner>
                Esta é a <strong>grade ideal</strong> para o próximo semestre: o que o fluxo manda
                cursar primeiro. Se é possível, depende da oferta de turmas, dos horários e das
                vagas na hora da matrícula.
            </IdealBanner>
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="text-xs text-muted-foreground">Quantas matérias quer pegar</span>
                <select
                    className={field}
                    value={count}
                    onChange={(event) => setCount(event.currentTarget.value)}
                >
                    {[2, 3, 4, 5, 6, 7, 8].map((value) => (
                        <option key={value} value={value}>
                            {value} matérias{value === 5 ? ' (normal)' : ''}
                        </option>
                    ))}
                </select>
            </label>
            {next ? (
                <>
                    <Card className="gap-1 px-4">
                        <p className="text-xs text-muted-foreground">
                            Sugestão para {projectedSemester(data.semester, 1)}
                        </p>
                        <p className="text-2xl font-semibold text-primary">
                            {plural(termSubjects(next), 'matéria', 'matérias')} ·{' '}
                            {hours(termHours(next))}
                        </p>
                    </Card>
                    <ListCard>
                        {next.subjects.map((subject) => (
                            <div
                                key={subject.code}
                                className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
                            >
                                <span className="min-w-0 font-medium wrap-anywhere">
                                    {name(subject)}
                                </span>
                                <span className="shrink-0 text-xs text-muted-foreground">
                                    {subject.code}
                                </span>
                            </div>
                        ))}
                        {next.optional.subjects > 0 && (
                            <Link
                                to="/formatura/$secao"
                                params={{ secao: 'optativas' }}
                                className="flex items-center justify-between gap-3 py-2.5 text-sm"
                            >
                                <ElectivesLabel count={next.optional.subjects} />
                                <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                                    Ver a lista
                                    <ChevronRight className="size-3.5" aria-hidden="true" />
                                </span>
                            </Link>
                        )}
                    </ListCard>
                    {others.length > 0 && (
                        <Disclosure
                            summaryClassName="font-semibold"
                            summary={<>Outras matérias que você já pode cursar ({others.length})</>}
                        >
                            <div className="mt-2">
                                <SubjectList
                                    subjects={others.slice(0, 20)}
                                    state={data.planning.state}
                                />
                            </div>
                        </Disclosure>
                    )}
                    <Link
                        to="/simulador"
                        className={cn(buttonVariants({ variant: 'outline' }), 'self-start')}
                    >
                        Montar a grade no simulador
                        <ChevronRight />
                    </Link>
                </>
            ) : plan.blocked.length > 0 ? (
                <BlockedNote blocked={plan.blocked} />
            ) : (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Não há matérias pendentes para sugerir. Confira as complementares.
                </p>
            )}
            <Note>
                A sugestão prioriza as matérias que destravam mais outras. A oferta de turmas e os
                horários você confere no simulador de grades. {disclaimer(data)}
            </Note>
        </div>
    );
}

type RemainingView = 'todas' | 'atrasadas' | 'agora';
const REMAINING_VIEWS: RemainingView[] = ['todas', 'atrasadas', 'agora'];

export function RemainingSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const rows = requirements(data.user.workload);
    const [view, setView] = useState<RemainingView>('todas');
    const [periodFilter, setPeriodFilter] = useState('');
    const [query, setQuery] = useState('');
    const now = useMemo(
        () => new Set(availableNow(model, state).map((subject) => subject.code)),
        [model, state]
    );
    const pending = model.subjects.filter((subject) => PENDING.has(state(subject)));
    const periods = [...new Set(pending.map((subject) => subject.period))].toSorted(
        (a, b) => a - b
    );
    const open = pending
        .filter(
            (subject) =>
                view === 'todas' ||
                (view === 'atrasadas' ? state(subject) === 'overdue' : now.has(subject.code))
        )
        .filter((subject) => !periodFilter || String(subject.period) === periodFilter)
        .filter(
            (subject) =>
                !query.trim() || fold(`${subject.name} ${subject.code}`).includes(fold(query))
        );
    const byPeriod = groupBy(open.map((subject) => [subject.period, subject] as const));
    return (
        <div className="flex flex-col gap-3">
            {rows.length > 0 && (
                <Card size="sm" className="gap-1">
                    <h2 className="px-3 pt-1 text-sm font-semibold">Horas que faltam</h2>
                    <dl className="divide-y divide-border px-3">
                        {rows.map((row) => (
                            <div
                                key={row.id}
                                className="flex items-baseline justify-between gap-3 py-2"
                            >
                                <dt className="text-sm text-muted-foreground">{row.label}</dt>
                                <dd className="text-sm font-medium tabular-nums">
                                    {row.pending > 0 ? `faltam ${hours(row.pending)}` : 'completas'}
                                    {row.completed !== null && row.required !== null && (
                                        <span className="font-normal text-muted-foreground">
                                            {' '}
                                            · {hours(row.completed)} de {hours(row.required)} feitas
                                        </span>
                                    )}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </Card>
            )}
            <h2 className="px-1 text-sm font-semibold">
                Obrigatórias pendentes{' '}
                <span className="font-normal text-muted-foreground">
                    {open.length === pending.length
                        ? `${open.length} · ${hours(open.reduce((sum, subject) => sum + (subject.hours ?? 0), 0))}`
                        : `${open.length} de ${pending.length} · ${hours(open.reduce((sum, subject) => sum + (subject.hours ?? 0), 0))}`}
                </span>
            </h2>
            <TabFilter
                label="Mostrar"
                value={view}
                options={REMAINING_VIEWS}
                labels={{ todas: 'Todas', atrasadas: 'Atrasadas', agora: 'Posso cursar agora' }}
                onChange={setView}
            />
            <div className="grid grid-cols-1 gap-2 desk:grid-cols-[minmax(0,1fr)_11rem]">
                <Input
                    value={query}
                    placeholder="Buscar matéria pendente"
                    aria-label="Buscar matéria pendente"
                    onChange={(event) => setQuery(event.currentTarget.value)}
                />
                {periods.length > 1 && (
                    <select
                        className={field}
                        aria-label="Filtrar por período"
                        value={periodFilter}
                        onChange={(event) => setPeriodFilter(event.currentTarget.value)}
                    >
                        <option value="">Todos os períodos</option>
                        {periods.map((period) => (
                            <option key={period} value={period}>
                                {period}º período
                            </option>
                        ))}
                    </select>
                )}
            </div>
            {open.length === 0 && <Note>Nenhuma obrigatória encontrada com esse filtro.</Note>}
            <FlowLink data={data} to="fluxo" label="Abrir o fluxograma do curso" />
            {[...byPeriod.entries()]
                .toSorted(([a], [b]) => a - b)
                .map(([period, items]) => (
                    <Card key={period} size="sm" className="gap-1">
                        <h3 className="px-3 pt-1 text-xs font-semibold text-muted-foreground">
                            {period}º período
                        </h3>
                        <ul className="divide-y divide-border px-3 text-sm">
                            {items.map((subject) => (
                                <li
                                    key={subject.code}
                                    className="flex justify-between gap-2 py-1.5"
                                >
                                    <span className="min-w-0 wrap-anywhere">
                                        {name(subject)}
                                        <OfferedAs subject={subject} />
                                    </span>
                                    <span
                                        className={cn(
                                            'shrink-0 text-xs',
                                            state(subject) === 'overdue'
                                                ? 'text-destructive'
                                                : 'text-muted-foreground'
                                        )}
                                    >
                                        {state(subject) === 'overdue'
                                            ? 'atrasada'
                                            : hours(subject.hours ?? 0)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Card>
                ))}
        </div>
    );
}

export function BottlenecksSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const [limit, setLimit] = useState('10');
    const [sort, setSort] = useState<'cadeia' | 'libera'>('cadeia');
    const [onlyNow, setOnlyNow] = useState(false);
    const now = useMemo(
        () => new Set(availableNow(model, state).map((subject) => subject.code)),
        [model, state]
    );
    const all = useMemo(
        () =>
            planFor(model, state, {
                ...SCENARIOS[1].scenario,
                bottleneckLimit: 40
            }).bottlenecks.flatMap((entry) => {
                const subject = model.byCode.get(entry.code);
                return subject ? [{ subject, chain: entry.chain, unlocks: entry.unlocks }] : [];
            }),
        [model, state]
    );
    const rows = all
        .filter((row) => !onlyNow || now.has(row.subject.code))
        .toSorted((a, b) =>
            sort === 'libera'
                ? b.unlocks - a.unlocks || b.chain - a.chain
                : b.chain - a.chain || b.unlocks - a.unlocks
        )
        .slice(0, Number(limit));
    return (
        <div className="flex flex-col gap-3">
            <Note>
                As matérias que mais atrasam a formatura se ficarem para depois: quanto maior a
                cadeia de pré-requisitos atrás delas, antes você deve cursá-las.
            </Note>
            <div className="grid grid-cols-2 gap-3 px-1 text-sm">
                <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Ordenar por</span>
                    <select
                        className={field}
                        value={sort}
                        onChange={(event) =>
                            setSort(event.currentTarget.value === 'libera' ? 'libera' : 'cadeia')
                        }
                    >
                        <option value="cadeia">Maior cadeia de pré-requisitos</option>
                        <option value="libera">Mais matérias liberadas</option>
                    </select>
                </label>
                <label className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Quantas mostrar</span>
                    <select
                        className={field}
                        value={limit}
                        onChange={(event) => setLimit(event.currentTarget.value)}
                    >
                        {[5, 10, 20, 40].map((count) => (
                            <option key={count} value={count}>
                                {count} matérias
                            </option>
                        ))}
                    </select>
                </label>
                <label className="col-span-2 flex items-center gap-2">
                    <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={onlyNow}
                        onChange={(event) => setOnlyNow(event.currentTarget.checked)}
                    />
                    Só as que já posso cursar agora
                </label>
            </div>
            {rows.length === 0 ? (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Nenhuma matéria pendente trava outras com esse filtro.
                </p>
            ) : (
                <ListCard>
                    {rows.map((row, index) => (
                        <div
                            key={row.subject.code}
                            className="flex items-center gap-3 py-2.5 text-sm"
                        >
                            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                {index + 1}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block font-medium wrap-anywhere">
                                    {name(row.subject)}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    libera {plural(row.unlocks, 'matéria', 'matérias')} · cadeia de{' '}
                                    {plural(row.chain, 'semestre', 'semestres')}
                                </span>
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                                {row.subject.code}
                            </span>
                        </div>
                    ))}
                </ListCard>
            )}
            <FlowLink data={data} to="estatisticas" label="Ver a previsão completa no fluxo" />
        </div>
    );
}

const QUESTIONS = [
    { id: 'need', label: 'O que me falta para cursar uma matéria?', subject: true },
    { id: 'unlocks', label: 'O que uma matéria libera?', subject: true },
    { id: 'chain', label: 'O que preciso cursar antes de uma matéria?', subject: true },
    { id: 'when', label: 'Quando posso cursar uma matéria?', subject: true },
    { id: 'now', label: 'O que posso cursar agora?', subject: false },
    { id: 'running', label: 'O que estou cursando agora?', subject: false },
    { id: 'next', label: 'O que pegar no próximo semestre?', subject: false },
    { id: 'free', label: 'Quais pendentes não têm pré-requisito?', subject: false },
    { id: 'stuck', label: 'Quais estão travadas por pré-requisito?', subject: false },
    { id: 'heavy', label: 'Quais pendentes têm mais horas?', subject: false },
    { id: 'percent', label: 'Quanto do fluxo já concluí?', subject: false },
    { id: 'hours', label: 'Quantas horas faltam em cada grupo?', subject: false },
    { id: 'earliest', label: 'Qual o semestre mais cedo para formar?', subject: false },
    { id: 'late', label: 'Quais matérias estão atrasadas?', subject: false },
    { id: 'left', label: 'Quanto falta para eu me formar?', subject: false },
    { id: 'delay', label: 'O que mais atrasa a minha formatura?', subject: false },
    { id: 'failone', label: 'E se eu reprovar em uma matéria?', subject: true },
    { id: 'opens', label: 'O que passar nas matérias em curso libera?', subject: false },
    { id: 'perterm', label: 'Quantas matérias faltam em cada período?', subject: false },
    { id: 'oldest', label: 'Qual a pendente mais antiga do fluxo?', subject: false },
    { id: 'perhours', label: 'Quantas horas por semestre preciso cursar?', subject: false },
    { id: 'count', label: 'Quantas matérias já concluí?', subject: false },
    { id: 'last', label: 'O que sobra para os últimos períodos?', subject: false }
] as const;
type QuestionId = (typeof QUESTIONS)[number]['id'];

const STATE_TEXT: Record<AcademicState, string> = {
    completed: 'já concluída',
    enrolled: 'em curso',
    overdue: 'atrasada',
    pending: 'pendente',
    unknown: 'sem informação'
};

export function AssistantSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const [question, setQuestion] = useState<QuestionId>('need');
    const [code, setCode] = useState('');
    const asked = QUESTIONS.find((item) => item.id === question) ?? QUESTIONS[0];
    const options = useMemo(
        () => model.subjects.toSorted((a, b) => a.name.localeCompare(b.name)),
        [model]
    );
    const status = asked.subject && code ? subjectStatus(model, state, code) : null;
    const plan = useMemo(() => planFor(model, state, SCENARIOS[1].scenario), [model, state]);
    const fastestPlan = useMemo(
        () => planFor(model, state, fastestScenario(data.user.period_max_workload)),
        [model, state, data.user.period_max_workload]
    );
    return (
        <div className="flex flex-col gap-3">
            <Note>
                Perguntas prontas respondidas com o seu histórico e o fluxo do curso, direto no
                aparelho, sem enviar nada para fora.
            </Note>
            <fieldset className="flex flex-wrap gap-1.5" aria-label="Perguntas">
                {QUESTIONS.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        aria-pressed={item.id === question}
                        onClick={() => setQuestion(item.id)}
                        className={cn(
                            'rounded-full px-3 py-1.5 text-left text-xs font-medium',
                            item.id === question
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground hover:text-foreground'
                        )}
                    >
                        {item.label}
                    </button>
                ))}
            </fieldset>
            {asked.subject && (
                <select
                    aria-label="Matéria"
                    className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
                    value={code}
                    onChange={(event) => setCode(event.currentTarget.value)}
                >
                    <option value="">Escolha a matéria</option>
                    {options.map((subject) => (
                        <option key={subject.code} value={subject.code}>
                            {name(subject)} ({subject.code})
                        </option>
                    ))}
                </select>
            )}
            <Card className="gap-2 px-4" aria-live="polite">
                {asked.subject && !status && (
                    <p className="text-sm text-muted-foreground">
                        Escolha uma matéria do fluxo para ver a resposta.
                    </p>
                )}
                {question === 'need' && status && <NeedAnswer status={status} />}
                {question === 'unlocks' && status && (
                    <>
                        <p className="text-sm font-medium">{name(status.subject)}</p>
                        {status.unlocks.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                Nenhuma matéria do fluxo exige esta como pré-requisito.
                            </p>
                        ) : (
                            <>
                                <p className="text-sm text-muted-foreground">
                                    É pré-requisito de{' '}
                                    {plural(status.unlocks.length, 'matéria', 'matérias')}:
                                </p>
                                <SubjectList subjects={status.unlocks} state={state} />
                            </>
                        )}
                    </>
                )}
                {question === 'chain' && status && (
                    <ChainAnswer data={data} code={status.subject.code} />
                )}
                {question === 'when' && status && (
                    <WhenAnswer data={data} code={status.subject.code} />
                )}
                {question === 'running' && (
                    <SubjectList
                        subjects={model.subjects.filter((subject) => state(subject) === 'enrolled')}
                        state={state}
                        empty="Nenhuma matéria do fluxo obrigatório em curso."
                    />
                )}
                {question === 'next' && (
                    <>
                        <p className="text-sm font-medium">
                            Grade ideal para {projectedSemester(data.semester, 1)}:
                        </p>
                        <SubjectList
                            subjects={plan.terms[0]?.subjects ?? []}
                            state={state}
                            empty={
                                plan.blocked.length > 0
                                    ? 'Nenhuma obrigatória pendente tem os pré-requisitos confirmados.'
                                    : 'Não há obrigatórias pendentes para sugerir.'
                            }
                        />
                        {(plan.terms[0]?.optional.subjects ?? 0) > 0 && (
                            <p className="text-sm">
                                <ElectivesLabel count={plan.terms[0].optional.subjects} />
                            </p>
                        )}
                    </>
                )}
                {question === 'free' && (
                    <SubjectList
                        subjects={model.subjects.filter(
                            (subject) =>
                                PENDING.has(state(subject)) &&
                                !(subject.prerequisites ?? []).some((group) => group.length > 0)
                        )}
                        state={state}
                        empty="Todas as pendentes têm algum pré-requisito."
                    />
                )}
                {question === 'stuck' && (
                    <SubjectList
                        subjects={model.subjects.filter(
                            (subject) =>
                                PENDING.has(state(subject)) &&
                                !subjectStatus(model, state, subject.code)?.canTake
                        )}
                        state={state}
                        empty="Nenhuma pendente está travada: todas têm os pré-requisitos cumpridos."
                    />
                )}
                {question === 'heavy' && (
                    <ul className="divide-y divide-border text-sm">
                        {model.subjects
                            .filter((subject) => PENDING.has(state(subject)))
                            .toSorted((a, b) => (b.hours ?? 0) - (a.hours ?? 0))
                            .slice(0, 5)
                            .map((subject) => (
                                <li
                                    key={subject.code}
                                    className="flex justify-between gap-2 py-1.5"
                                >
                                    <span className="min-w-0 wrap-anywhere">{name(subject)}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        {hours(subject.hours ?? 0)}
                                    </span>
                                </li>
                            ))}
                    </ul>
                )}
                {question === 'percent' && (
                    <p className="text-sm">
                        Você concluiu <strong>{progressOf(model, state).percent}%</strong> do fluxo
                        obrigatório ({hours(progressOf(model, state).hoursDone)} de{' '}
                        {hours(progressOf(model, state).hoursTotal)}).
                    </p>
                )}
                {question === 'hours' && (
                    <ul className="text-sm">
                        {requirements(data.user.workload).map((row) => (
                            <li key={row.id} className="flex justify-between gap-2 py-1">
                                <span>{row.label}</span>
                                <span className="text-muted-foreground">
                                    {row.pending > 0 ? `faltam ${hours(row.pending)}` : 'completas'}
                                </span>
                            </li>
                        ))}
                        {requirements(data.user.workload).length === 0 && (
                            <li className="text-muted-foreground">
                                O SIGAA não informou as horas.
                            </li>
                        )}
                    </ul>
                )}
                {question === 'earliest' && (
                    <p className="text-sm">
                        Pelas regras do fluxo, o mais cedo é{' '}
                        <strong>
                            {forecastText(
                                forecast(fastestPlan, data.semester),
                                'agora: nada pendente'
                            )}
                        </strong>
                        , pegando o máximo permitido por semestre. No ritmo normal, seria{' '}
                        {forecastText(forecast(plan, data.semester), 'agora')}.
                    </p>
                )}
                {question === 'now' && (
                    <>
                        <p className="text-sm font-medium">Você já cumpre os pré-requisitos de:</p>
                        <SubjectList
                            subjects={availableNow(model, state)}
                            state={state}
                            empty="Nenhuma matéria pendente com pré-requisitos cumpridos."
                        />
                    </>
                )}
                {question === 'late' && (
                    <SubjectList
                        subjects={model.subjects.filter((subject) => state(subject) === 'overdue')}
                        state={state}
                        empty="Nenhuma matéria atrasada em relação ao seu período."
                    />
                )}
                {question === 'left' && (
                    <p className="text-sm">
                        Em ritmo normal faltam{' '}
                        <strong>{plural(plan.remainingSemesters, 'semestre', 'semestres')}</strong>
                        {plan.remainingSemesters > 0 && (
                            <> (até {projectedSemester(data.semester, plan.remainingSemesters)})</>
                        )}
                        {plan.remainingSemesters > 0 &&
                            `: ${loadText(forecast(plan, data.semester))}`}
                        .
                        {plan.blocked.length > 0 &&
                            ` ${plural(plan.blocked.length, 'matéria ficou', 'matérias ficaram')} fora dessa conta por falta de pré-requisito confirmado.`}
                        {requirements(data.user.workload)
                            .filter((row) => row.pending > 0 && row.id === 'complementary')
                            .map(
                                (row) =>
                                    ` Ainda faltam ${hours(row.pending)} de ${row.label.toLowerCase()}.`
                            )
                            .join('')}
                    </p>
                )}
                {question === 'failone' && status && (
                    <FailOneAnswer data={data} code={status.subject.code} />
                )}
                {question === 'opens' && <OpensAnswer data={data} />}
                {question === 'perterm' && <PerTermAnswer data={data} />}
                {question === 'oldest' && (
                    <SubjectList
                        subjects={model.subjects
                            .filter((subject) => PENDING.has(state(subject)))
                            .toSorted((a, b) => a.period - b.period || a.name.localeCompare(b.name))
                            .slice(0, 5)}
                        state={state}
                        empty="Nenhuma matéria pendente no fluxo."
                    />
                )}
                {question === 'perhours' && (
                    <p className="text-sm">
                        No ritmo normal, cerca de <strong>{hours(perSemester(plan))}</strong> por
                        semestre ({plural(plan.remainingSemesters, 'semestre', 'semestres')}). Para
                        formar o mais cedo possível, cerca de{' '}
                        <strong>{hours(perSemester(fastestPlan))}</strong>.
                    </p>
                )}
                {question === 'count' && (
                    <p className="text-sm">
                        <strong>
                            {
                                model.subjects.filter((subject) => state(subject) === 'completed')
                                    .length
                            }
                        </strong>{' '}
                        de {model.subjects.length} matérias do fluxo obrigatório concluídas, mais{' '}
                        {model.subjects.filter((subject) => state(subject) === 'enrolled').length}{' '}
                        em curso.
                    </p>
                )}
                {question === 'last' && (
                    <SubjectList
                        subjects={model.subjects
                            .filter((subject) => PENDING.has(state(subject)))
                            .filter(
                                (subject) =>
                                    subject.period >=
                                    Math.max(...model.subjects.map((item) => item.period)) - 1
                            )}
                        state={state}
                        empty="Nada pendente nos últimos períodos."
                    />
                )}
                {question === 'delay' && (
                    <>
                        <p className="text-sm font-medium">Estas matérias travam mais outras:</p>
                        <ul className="text-sm">
                            {plan.bottlenecks.map((entry) => (
                                <li key={entry.code} className="py-1">
                                    {titleCase(entry.name)}{' '}
                                    <span className="text-xs text-muted-foreground">
                                        · libera {entry.unlocks}
                                    </span>
                                </li>
                            ))}
                            {plan.bottlenecks.length === 0 && (
                                <li className="text-muted-foreground">
                                    Nenhuma matéria pendente trava outras.
                                </li>
                            )}
                        </ul>
                    </>
                )}
            </Card>
        </div>
    );
}

function FailOneAnswer({ data, code }: { data: Ready; code: string }) {
    const { model, state } = data.planning;
    const subject = model.byCode.get(code);
    const rows = useMemo(
        () =>
            [4, 5, 6].map((count) => ({
                count,
                impact: failureImpact(model, state, [code], data.semester, {
                    maxSubjects: count,
                    maxHours: null,
                    failures: []
                })
            })),
        [model, state, code, data.semester]
    );
    if (!subject) return null;
    if (state(subject) === 'completed')
        return <p className="text-sm">Você já concluiu {name(subject)}.</p>;
    return (
        <>
            <p className="text-sm font-medium">Se você reprovar em {name(subject)}:</p>
            <ul className="divide-y divide-border text-sm">
                {rows.map(({ count, impact }) => (
                    <li key={count} className="flex justify-between gap-2 py-1.5">
                        <span>Ritmo de {count} matérias</span>
                        <span className="text-right text-muted-foreground">
                            {impact.extraSemesters > 0
                                ? `${forecastText(impact.after)} (+${plural(impact.extraSemesters, 'semestre', 'semestres')})`
                                : `${forecastText(impact.after, 'agora')}, sem atraso`}
                        </span>
                    </li>
                ))}
            </ul>
        </>
    );
}

function OpensAnswer({ data }: { data: Ready }) {
    const unlocks = unlockedByEnrolled(data.planning.model, data.planning.state).filter(
        (item) => item.opens.length > 0
    );
    if (unlocks.length === 0)
        return (
            <p className="text-sm text-muted-foreground">
                Passar nas matérias em curso não libera nenhuma outra do fluxo.
            </p>
        );
    return (
        <ul className="divide-y divide-border text-sm">
            {unlocks.map((item) => (
                <li key={item.subject.code} className="py-1.5">
                    <span className="font-medium">{name(item.subject)}</span>
                    <span className="block text-xs text-muted-foreground">
                        libera {item.opens.map((subject) => name(subject)).join(', ')}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function PerTermAnswer({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const periods = [...new Set(model.subjects.map((subject) => subject.period))].toSorted(
        (a, b) => a - b
    );
    return (
        <ul className="divide-y divide-border text-sm tabular-nums">
            {periods.map((period) => {
                const inPeriod = model.subjects.filter((subject) => subject.period === period);
                const pending = inPeriod.filter((subject) => PENDING.has(state(subject))).length;
                return (
                    <li key={period} className="flex justify-between gap-2 py-1.5">
                        <span>{period}º período</span>
                        <span className="text-muted-foreground">
                            {pending === 0
                                ? 'tudo concluído ou em curso'
                                : `${pending} de ${inPeriod.length} pendentes`}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

function ChainAnswer({ data, code }: { data: Ready; code: string }) {
    const { model, state } = data.planning;
    const chain = missingChain(model, state, code);
    const subject = model.byCode.get(code);
    if (!subject) return null;
    if (state(subject) === 'completed')
        return <p className="text-sm">Você já concluiu {name(subject)}.</p>;
    const before = chain.filter((item) => item.code !== code);
    const status = subjectStatus(model, state, code);
    const outside = status ? outsideRequirements(model, state, status) : [];
    const external = outside.length > 0 && (
        <p className="text-sm">
            {before.length > 0 ? 'Também exige' : `${name(subject)} exige`}{' '}
            {outside.map((item) => `${titleCase(item.name)} (${item.code})`).join(', ')}, que não
            está no fluxo do seu curso nem no seu histórico. Confira no SIGAA ou com a coordenação.
        </p>
    );
    if (before.length === 0 && external) return external;
    return before.length === 0 ? (
        <p className="text-sm">
            Não falta nada antes: você já pode cursar <strong>{name(subject)}</strong>.
        </p>
    ) : (
        <>
            <p className="text-sm font-medium">
                Antes de {name(subject)}, cursar nesta ordem (pela opção mais curta):
            </p>
            <ol className="list-decimal pl-5 text-sm">
                {before.map((item) => (
                    <li key={item.code} className="py-0.5">
                        {name(item)}{' '}
                        <span className="text-xs text-muted-foreground">
                            · {STATE_TEXT[state(item)]}
                        </span>
                    </li>
                ))}
            </ol>
            {external}
        </>
    );
}

function WhenAnswer({ data, code }: { data: Ready; code: string }) {
    const { model, state } = data.planning;
    const plan = useMemo(() => planFor(model, state, SCENARIOS[1].scenario), [model, state]);
    const subject = model.byCode.get(code);
    if (!subject) return null;
    if (state(subject) === 'completed')
        return <p className="text-sm">Você já concluiu {name(subject)}.</p>;
    if (state(subject) === 'enrolled')
        return <p className="text-sm">{name(subject)} está em curso neste semestre.</p>;
    const term = termOf(plan, code);
    return term === null ? (
        <p className="text-sm">
            {name(subject)} não entrou no plano: confira os pré-requisitos no assistente.
        </p>
    ) : (
        <p className="text-sm">
            No ritmo normal, {name(subject)} entra em{' '}
            <strong>{projectedSemester(data.semester, term)}</strong> (
            {term === 1 ? 'já no próximo semestre' : `${term}º semestre do plano`}).
        </p>
    );
}

export function SubjectList({
    subjects,
    state,
    empty
}: {
    subjects: FlowSubject[];
    state: (subject: FlowSubject) => AcademicState;
    empty?: string;
}) {
    if (subjects.length === 0)
        return <p className="text-sm text-muted-foreground">{empty ?? 'Nenhuma.'}</p>;
    return (
        <ul className="divide-y divide-border text-sm">
            {subjects.map((subject) => (
                <li key={subject.code} className="flex justify-between gap-2 py-1.5">
                    <span className="min-w-0 wrap-anywhere">
                        {name(subject)}
                        {state(subject) !== 'completed' && <OfferedAs subject={subject} />}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                        {STATE_TEXT[state(subject)]}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function NeedAnswer({ status }: { status: NonNullable<ReturnType<typeof subjectStatus>> }) {
    if (status.state === 'completed')
        return <p className="text-sm">Você já concluiu {name(status.subject)}.</p>;
    return (
        <>
            <p className="text-sm font-medium">
                {name(status.subject)}:{' '}
                {status.canTake ? 'você já pode cursar' : 'ainda faltam pré-requisitos'}
                {status.state === 'enrolled' && ' (em curso)'}.
            </p>
            {status.prerequisites.length === 0 && (
                <p className="text-sm text-muted-foreground">Não tem pré-requisitos.</p>
            )}
            {status.prerequisites.map((group, index) => (
                <div key={group.codes.map((item) => item.code).join('+')} className="text-sm">
                    {status.prerequisites.length > 1 && (
                        <p className="text-xs font-medium text-muted-foreground">
                            Opção {index + 1}
                            {group.met ? ' (cumprida)' : ''}
                        </p>
                    )}
                    <ul>
                        {group.codes.map((item) => (
                            <li key={item.code} className="flex items-center gap-2 py-0.5">
                                <CheckCircle2
                                    className={cn(
                                        'size-4 shrink-0',
                                        item.done ? 'text-primary' : 'text-muted-foreground/40'
                                    )}
                                    aria-hidden="true"
                                />
                                <span
                                    className={
                                        item.done ? 'text-muted-foreground line-through' : undefined
                                    }
                                >
                                    {titleCase(item.name)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
            {status.corequisites.length > 0 && (
                <p className="text-xs text-muted-foreground">
                    Correquisito (cursar junto ou antes):{' '}
                    {status.corequisites
                        .flatMap((group) => group.codes.map((item) => titleCase(item.name)))
                        .join(', ')}
                    .
                </p>
            )}
        </>
    );
}

export function TargetSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const courseMax = data.user.period_max_workload ?? null;
    const fastest = useMemo(
        () => planFor(model, state, fastestScenario(courseMax)),
        [model, state, courseMax]
    );
    const minimum = Math.max(1, fastest.remainingSemesters);
    const [extra, setExtra] = useState(1);
    const semesters = minimum + extra - 1;
    const pace = useMemo(
        () => paceFor(model, state, semesters, { maxHours: courseMax }),
        [model, state, semesters, courseMax]
    );
    const options = Array.from({ length: 8 }, (_, index) => minimum + index);
    const target = projectedSemester(data.semester, semesters);
    if (fastest.remainingSemesters === 0)
        return (
            <div className="flex flex-col gap-3">
                <TermList plan={fastest} current={data.semester} />
                <Note>{disclaimer(data)}</Note>
            </div>
        );
    return (
        <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="font-medium">Quero formar no fim de</span>
                <select
                    className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
                    value={String(semesters)}
                    onChange={(event) => setExtra(Number(event.currentTarget.value) - minimum + 1)}
                >
                    {options.map((count) => (
                        <option key={count} value={count}>
                            {projectedSemester(data.semester, count)} (
                            {plural(count, 'semestre', 'semestres')})
                            {count === minimum ? ' — o mais cedo possível' : ''}
                        </option>
                    ))}
                </select>
            </label>
            {pace ? (
                <>
                    <Card className="gap-1 px-4" aria-live="polite">
                        <p className="text-xs text-muted-foreground">Para formar em {target}</p>
                        <p className="text-2xl font-semibold text-primary">
                            até {plural(pace.maxSubjects, 'matéria', 'matérias')} por semestre
                        </p>
                        <p className="text-sm text-muted-foreground">
                            {loadText(forecast(pace.plan, data.semester))} em{' '}
                            {plural(pace.plan.remainingSemesters, 'semestre', 'semestres')} · cerca
                            de {hours(perSemester(pace.plan))} por semestre
                            {courseMax !== null &&
                                `, sem passar do máximo de ${hours(courseMax)} do seu curso`}
                            .
                        </p>
                    </Card>
                    <TermList plan={pace.plan} current={data.semester} />
                </>
            ) : (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Em {target} não dá: pelos pré-requisitos e pela carga que falta, são pelo menos{' '}
                    {plural(minimum, 'semestre', 'semestres')}.
                </p>
            )}
            <Note>{disclaimer(data)}</Note>
        </div>
    );
}

export function UnlockSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const unlocks = useMemo(() => unlockedByEnrolled(model, state), [model, state]);
    return (
        <div className="flex flex-col gap-3">
            <Note>
                Supondo aprovação em tudo o que você cursa agora, estas são as matérias que passam a
                ter os pré-requisitos cumpridos.
            </Note>
            {unlocks.length === 0 ? (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Você não tem matérias do fluxo obrigatório em curso neste semestre.
                </p>
            ) : (
                unlocks.map((item) => (
                    <Card key={item.subject.code} size="sm" className="gap-1">
                        <h3 className="px-3 pt-1 text-sm font-semibold">{name(item.subject)}</h3>
                        <div className="px-3 pb-1 text-sm">
                            {item.opens.length === 0 ? (
                                <p className="text-muted-foreground">
                                    Não libera nenhuma matéria sozinha.
                                </p>
                            ) : (
                                <SubjectList subjects={item.opens} state={state} />
                            )}
                        </div>
                    </Card>
                ))
            )}
        </div>
    );
}
