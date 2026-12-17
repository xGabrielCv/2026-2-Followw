import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, GraduationCap } from 'lucide-react';
import { useMemo, useState, useSyncExternalStore } from 'react';

import { ErrorCard } from '#/components/ErrorState';
import { FreeCreditsEstimator } from '#/components/graduation/FreeCreditsEstimator';
import {
    DISCLAIMER,
    FlowLink,
    fold,
    hours,
    name,
    Note,
    PENDING,
    plural,
    SubjectList,
    type Ready
} from '#/components/graduation/Sections';
import { ListCard } from '#/components/ListCard';
import { LoadingText } from '#/components/LoadingText';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { areaOf, entryUnreliable } from '#/lib/cohort';
import { groupBy } from '#/lib/curriculum/graph';
import { projectedSemester } from '#/lib/curriculum/statistics';
import { historyStatistics } from '#/lib/curriculum/statistics';
import {
    CHECKLIST,
    failureImpact,
    forecast,
    freeHoursPlan,
    ownPace,
    planFor,
    progressOf,
    recoveryPace,
    requirements,
    SCENARIOS,
    type ChecklistAuto
} from '#/lib/graduation-plan';
import { accountStore, flushLocalStorage } from '#/lib/local-storage';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import {
    courseIndicatorsQueryOptions,
    formatIndicatorNumber,
    formatIndicatorPercent
} from '#/queries/indicators';

const select = 'h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm';

/* ---------------------------------------------------------------- E se eu reprovar? */

const RHYTHMS = [4, 5, 6, 7, 8] as const;
const RHYTHM_LABEL: Record<string, string> = {
    '4': 'Leve (4)',
    '5': 'Normal (5)',
    '6': '+1 matéria (6)',
    '7': '+2 matérias (7)',
    '8': 'Pesado (8)'
};

export function FailureSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const normal = useMemo(() => planFor(model, state, SCENARIOS[1].scenario), [model, state]);
    const candidates = useMemo(() => {
        const suggested = new Set((normal.terms[0]?.subjects ?? []).map((item) => item.code));
        const rank = (code: string, current: string) =>
            current === 'enrolled' ? 0 : suggested.has(code) ? 1 : 2;
        return model.subjects
            .filter((subject) => state(subject) !== 'completed')
            .toSorted(
                (a, b) =>
                    rank(a.code, state(a)) - rank(b.code, state(b)) ||
                    a.period - b.period ||
                    a.code.localeCompare(b.code)
            );
    }, [model, state, normal]);
    const [query, setQuery] = useState('');
    const [chosen, setChosen] = useState<string[]>([]);
    const [rhythm, setRhythm] = useState('5');
    const maxSubjects = Number(rhythm);
    const shown = candidates.filter(
        (subject) =>
            chosen.includes(subject.code) ||
            !query.trim() ||
            fold(`${subject.name} ${subject.code}`).includes(fold(query))
    );
    const rows = useMemo(
        () =>
            RHYTHMS.map((count) => ({
                count,
                impact: failureImpact(model, state, chosen, data.semester, {
                    maxSubjects: count,
                    maxHours: null,
                    failures: []
                })
            })),
        [model, state, chosen, data.semester]
    );
    const current = rows.find((row) => row.count === maxSubjects) ?? rows[1];
    const recovery = useMemo(
        () => recoveryPace(model, state, chosen, data.semester),
        [model, state, chosen, data.semester]
    );
    const toggle = (code: string) =>
        setChosen((list) =>
            list.includes(code) ? list.filter((item) => item !== code) : [...list, code]
        );
    return (
        <div className="flex flex-col gap-3">
            <Note>
                Marque as matérias em que você teme reprovar: cada uma gasta o semestre e volta ao
                plano. Depois escolha o ritmo para os próximos semestres, porque pegar uma matéria a
                mais pode compensar a reprovação.
            </Note>
            <Input
                value={query}
                placeholder="Buscar matéria pelo nome ou código"
                aria-label="Buscar matéria"
                onChange={(event) => setQuery(event.currentTarget.value)}
            />
            <ListCard>
                {shown.slice(0, 40).map((subject) => (
                    <label key={subject.code} className="flex items-center gap-3 py-3 text-sm">
                        <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={chosen.includes(subject.code)}
                            onChange={() => toggle(subject.code)}
                        />
                        <span className="min-w-0 flex-1 wrap-anywhere">{name(subject)}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                            {state(subject) === 'enrolled'
                                ? 'em curso'
                                : `${subject.period}º período`}
                        </span>
                    </label>
                ))}
                {shown.length === 0 && (
                    <p className="py-3 text-center text-sm text-muted-foreground">
                        Nenhuma matéria encontrada.
                    </p>
                )}
            </ListCard>
            {shown.length > 40 && <Note>Mostrando 40 de {shown.length}. Refine a busca.</Note>}
            {chosen.length > 0 && (
                <>
                    <TabFilter
                        label="Ritmo depois da reprovação"
                        value={rhythm}
                        options={RHYTHMS.map(String)}
                        labels={RHYTHM_LABEL}
                        onChange={setRhythm}
                    />
                    <Card className="gap-1 px-4" aria-live="polite">
                        <p className="text-xs text-muted-foreground">
                            Reprovando, com {plural(maxSubjects, 'matéria', 'matérias')} por
                            semestre
                        </p>
                        <p className="text-2xl font-semibold text-primary">
                            {current.impact.after.lastSemester ?? 'Sem pendências'}
                        </p>
                        <p className="text-sm text-muted-foreground">
                            {current.impact.extraSemesters > 0
                                ? `${plural(current.impact.extraSemesters, 'semestre a mais', 'semestres a mais')} do que sem reprovar neste mesmo ritmo (${current.impact.before.lastSemester ?? 'sem pendências'}).`
                                : 'Neste ritmo a reprovação não atrasa a formatura.'}
                        </p>
                    </Card>
                    <Card size="sm" className="gap-1">
                        <h2 className="px-3 pt-1 text-sm font-semibold">Comparando os ritmos</h2>
                        <table className="w-full text-sm tabular-nums">
                            <caption className="sr-only">
                                Semestre de formatura sem e com reprovação, em cada ritmo
                            </caption>
                            <thead>
                                <tr className="text-left text-xs text-muted-foreground">
                                    <th className="px-3 py-1 font-medium">Por semestre</th>
                                    <th className="py-1 font-medium">Sem reprovar</th>
                                    <th className="py-1 pr-3 font-medium">Reprovando</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.map((row) => (
                                    <tr
                                        key={row.count}
                                        className={cn(row.count === maxSubjects && 'bg-primary/5')}
                                    >
                                        <th
                                            scope="row"
                                            className="px-3 py-1.5 text-left font-medium"
                                        >
                                            {row.count} matérias
                                        </th>
                                        <td className="py-1.5">
                                            {row.impact.before.lastSemester ?? '—'}
                                        </td>
                                        <td
                                            className={cn(
                                                'py-1.5 pr-3',
                                                row.impact.extraSemesters > 0
                                                    ? 'text-destructive'
                                                    : 'text-success'
                                            )}
                                        >
                                            {row.impact.after.lastSemester ?? '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </Card>
                    <p className="rounded-xl bg-primary/10 p-3 text-sm">
                        {recovery.maxSubjects === null
                            ? 'Nem pegando 12 matérias por semestre dá para manter a previsão original: a reprovação atrasa a formatura.'
                            : recovery.maxSubjects === 5
                              ? `Mesmo com ${plural(chosen.length, 'reprovação', 'reprovações')}, o ritmo normal (5 matérias) mantém a previsão de ${recovery.base.lastSemester ?? 'agora'}.`
                              : `Para manter a previsão de ${recovery.base.lastSemester ?? 'agora'}, você precisaria pegar até ${plural(recovery.maxSubjects, 'matéria', 'matérias')} por semestre (${recovery.maxSubjects - 5} a mais que o normal).`}
                    </p>
                </>
            )}
            <Note>
                A carga a mais precisa caber no limite de horas do seu curso e nos horários das
                turmas. {DISCLAIMER}
            </Note>
            <FlowLink
                data={data}
                to="estatisticas"
                label="Planejador do fluxo, com reprovações detalhadas"
            />
        </div>
    );
}

/* ---------------------------------------------------------------- Meu progresso */

type Group = 'geral' | 'obrigatorias' | 'optativas' | 'complementares';
const GROUPS: Group[] = ['geral', 'obrigatorias', 'optativas', 'complementares'];
const GROUP_LABEL: Record<Group, string> = {
    geral: 'Geral',
    obrigatorias: 'Obrigatórias',
    optativas: 'Optativas',
    complementares: 'Complementares'
};

const percent = (done: number, required: number) =>
    required > 0 ? Math.min(100, Math.floor((done * 100) / required)) : 100;

export function ProgressSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const result = progressOf(model, state);
    const workload = data.user.workload;
    const rows = requirements(workload);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const mandatoryRow = byId.get('mandatory');
    const mandatoryDone = mandatoryRow?.completed ?? result.hoursDone;
    const mandatoryRequired = mandatoryRow?.required ?? result.hoursTotal;
    const mandatoryPercent =
        mandatoryRow?.completed != null && mandatoryRow.required != null
            ? percent(mandatoryRow.completed, mandatoryRow.required)
            : result.percent;
    const tiles = [
        {
            id: 'obrigatorias' as const,
            percent: mandatoryPercent,
            detail: `${hours(mandatoryDone)} de ${hours(mandatoryRequired)}`
        },
        ...(['optional', 'complementary'] as const).map((id) => {
            const row = byId.get(id);
            const pct =
                row && row.completed !== null && row.required !== null
                    ? row.required === 0 && row.pending === 0
                        ? 100
                        : percent(row.completed, row.required)
                    : row && row.pending === 0
                      ? 100
                      : null;
            return {
                id: id === 'optional' ? ('optativas' as const) : ('complementares' as const),
                percent: pct,
                detail: row
                    ? row.required != null && row.completed != null
                        ? row.pending > 0
                            ? `${hours(row.completed)} de ${hours(row.required)} · faltam ${hours(row.pending)}`
                            : `${hours(row.required)} completas`
                        : row.pending > 0
                          ? `faltam ${hours(row.pending)}`
                          : 'completas'
                    : 'sem dado do SIGAA'
            };
        })
    ];
    const known = tiles.filter((tile) => tile.percent !== null);
    const overallCompleted =
        workload && workload.total > 0
            ? Math.max(
                  0,
                  workload.total -
                      workload.pending_mandatory -
                      workload.pending_optional -
                      workload.pending_complementary
              )
            : null;
    const overall =
        workload && workload.total > 0 && overallCompleted !== null
            ? Math.min(100, Math.round((overallCompleted * 100) / workload.total))
            : known.length > 0
              ? Math.floor(known.reduce((sum, tile) => sum + (tile.percent ?? 0), 0) / known.length)
              : result.percent;

    const [group, setGroup] = useState<Group>('geral');
    const [filter, setFilter] = useState<'todas' | 'completed' | 'enrolled' | 'pending'>('todas');
    const [subjectQuery, setSubjectQuery] = useState('');
    const periods = [
        ...groupBy(model.subjects.map((subject) => [subject.period, subject] as const))
    ]
        .toSorted(([a], [b]) => a - b)
        .map(([period, items]) => ({
            period,
            items,
            done: items.filter((item) => state(item) === 'completed').length,
            running: items.filter((item) => state(item) === 'enrolled').length
        }));
    const matches = (subject: (typeof model.subjects)[number]) =>
        (filter === 'todas' ||
            (filter === 'pending' ? PENDING.has(state(subject)) : state(subject) === filter)) &&
        (!subjectQuery.trim() ||
            fold(`${subject.name} ${subject.code}`).includes(fold(subjectQuery)));
    const FILTERS = ['todas', 'completed', 'enrolled', 'pending'] as const;
    const tile = (id: Group) =>
        id === 'geral'
            ? {
                  percent: overall,
                  detail:
                      workload && overallCompleted !== null && workload.total > 0
                          ? `${hours(overallCompleted)} de ${hours(workload.total)}`
                          : workload
                            ? 'de toda a carga do curso'
                            : 'média dos grupos'
              }
            : (tiles.find((item) => item.id === id) ?? { percent: null, detail: '' });

    return (
        <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
                {GROUPS.map((id) => {
                    const item = tile(id);
                    return (
                        <button
                            key={id}
                            type="button"
                            aria-pressed={group === id}
                            onClick={() => setGroup(id)}
                            className={cn(
                                'flex flex-col gap-1 rounded-2xl bg-card p-3 text-left ring-1 ring-foreground/8',
                                group === id && 'ring-2 ring-primary'
                            )}
                        >
                            <span className="text-xs text-muted-foreground">{GROUP_LABEL[id]}</span>
                            <span className="text-2xl font-semibold text-primary tabular-nums">
                                {item.percent === null ? '—' : `${item.percent}%`}
                            </span>
                            <progress
                                className="h-1.5 w-full overflow-hidden rounded-full accent-primary"
                                value={item.percent ?? 0}
                                max={100}
                                aria-label={`${GROUP_LABEL[id]} concluídas`}
                            />
                            <span className="text-xs text-muted-foreground">{item.detail}</span>
                        </button>
                    );
                })}
            </div>
            {result.inProgress > 0 && (
                <Note>
                    {hours(result.inProgress)} das obrigatórias estão em curso neste semestre.
                </Note>
            )}

            {group === 'obrigatorias' || group === 'geral' ? (
                <>
                    <TabFilter
                        label="Mostrar matérias"
                        value={filter}
                        options={FILTERS}
                        labels={{
                            todas: 'Todas',
                            completed: 'Concluídas',
                            enrolled: 'Em curso',
                            pending: 'Pendentes'
                        }}
                        onChange={setFilter}
                    />
                    <Input
                        value={subjectQuery}
                        placeholder="Filtrar obrigatória por nome ou código"
                        aria-label="Filtrar obrigatória por nome ou código"
                        onChange={(event) => setSubjectQuery(event.currentTarget.value)}
                    />
                    {periods.map((item) => {
                        const visible = item.items.filter(matches);
                        if (visible.length === 0) return null;
                        return (
                            <Card key={item.period} size="sm" className="gap-1">
                                <div className="flex items-center gap-3 px-3 pt-1">
                                    <h3 className="w-20 shrink-0 text-sm font-semibold">
                                        {item.period}º período
                                    </h3>
                                    <progress
                                        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full accent-primary"
                                        value={item.done}
                                        max={item.items.length || 1}
                                        aria-label={`${item.period}º período`}
                                    />
                                    <span className="text-xs text-muted-foreground tabular-nums">
                                        {item.done}/{item.items.length}
                                    </span>
                                </div>
                                <div className="px-3 pb-1">
                                    <SubjectList subjects={visible} state={state} />
                                </div>
                            </Card>
                        );
                    })}
                </>
            ) : (
                <Card className="gap-2 px-4">
                    <h2 className="text-sm font-semibold">{GROUP_LABEL[group]}</h2>
                    {(() => {
                        const row = byId.get(group === 'optativas' ? 'optional' : 'complementary');
                        if (!row)
                            return (
                                <p className="text-sm text-muted-foreground">
                                    O SIGAA não informou as horas deste grupo.
                                </p>
                            );
                        return (
                            <p className="text-sm">
                                {row.completed !== null && row.required !== null && (
                                    <>
                                        Você já fez <strong>{hours(row.completed)}</strong> de{' '}
                                        <strong>{hours(row.required)}</strong>.{' '}
                                    </>
                                )}
                                {row.pending > 0 ? (
                                    <>
                                        Faltam <strong>{hours(row.pending)}</strong>.
                                    </>
                                ) : (
                                    'Este grupo está completo.'
                                )}
                            </p>
                        );
                    })()}
                    <Note>
                        As horas vêm do perfil do SIGAA. A lista do que ainda dá para cursar está em
                        Optativas e complementares.
                    </Note>
                </Card>
            )}
            <FlowLink
                data={data}
                to="estatisticas"
                label="Ver as estatísticas completas do fluxo"
            />
        </div>
    );
}

/* ---------------------------------------------------------------- Optativas e complementares */

type Kind = 'todas' | 'optativas' | 'complementares';
type Size = 'todas' | 'ate30' | '60' | '90mais';
type Order = 'nome' | 'horas' | 'codigo';
const SIZES: Size[] = ['todas', 'ate30', '60', '90mais'];
const ORDERS: Order[] = ['nome', 'horas', 'codigo'];

export function ElectivesSection({ data }: { data: Ready }) {
    const matrix = data.matrix;
    const completed = data.completedCodes;
    const [query, setQuery] = useState('');
    const [kind, setKind] = useState<Kind>('todas');
    const [size, setSize] = useState<Size>('todas');
    const [unit, setUnit] = useState('');
    const [onlyAvailable, setOnlyAvailable] = useState(false);
    const [order, setOrder] = useState<Order>('nome');
    const text = fold(query);

    const all = useMemo(() => {
        if (!matrix) return [];
        const entries = [
            ...matrix.periods
                .filter((block) => block.period === 0)
                .flatMap((block) =>
                    block.subjects.map((subject) => ({ subject, kind: 'optativas' as const }))
                ),
            ...matrix.complementary.map((subject) => ({ subject, kind: 'complementares' as const }))
        ];
        return [...new Map(entries.map((entry) => [entry.subject.code, entry])).values()].filter(
            (entry) => entry.subject.name
        );
    }, [matrix]);
    const done = useMemo(() => new Set(completed), [completed]);
    const pending = useMemo(
        () => all.filter((entry) => !done.has(entry.subject.code)),
        [all, done]
    );
    const units = useMemo(
        () =>
            [
                ...new Set(
                    pending.flatMap((entry) =>
                        entry.subject.unit ? [entry.subject.unit.name] : []
                    )
                )
            ].toSorted((a, b) => a.localeCompare(b)),
        [pending]
    );
    const canTake = (subject: (typeof all)[number]['subject']) => {
        const groups = (subject.prerequisites ?? []).filter((group) => group.length > 0);
        return (
            groups.length === 0 || groups.some((group) => group.every(({ code }) => done.has(code)))
        );
    };
    const list = useMemo(() => {
        const hoursOf = (entry: (typeof all)[number]) => entry.subject.hours ?? 0;
        return pending
            .filter((entry) => kind === 'todas' || entry.kind === kind)
            .filter(
                (entry) =>
                    size === 'todas' ||
                    (size === 'ate30' && hoursOf(entry) <= 30) ||
                    (size === '60' && hoursOf(entry) > 30 && hoursOf(entry) < 90) ||
                    (size === '90mais' && hoursOf(entry) >= 90)
            )
            .filter((entry) => !unit || entry.subject.unit?.name === unit)
            .filter((entry) => !onlyAvailable || canTake(entry.subject))
            .filter(
                (entry) =>
                    !text || fold(`${entry.subject.name} ${entry.subject.code}`).includes(text)
            )
            .toSorted((a, b) =>
                order === 'horas'
                    ? hoursOf(b) - hoursOf(a) ||
                      (a.subject.name ?? '').localeCompare(b.subject.name ?? '')
                    : order === 'codigo'
                      ? a.subject.code.localeCompare(b.subject.code)
                      : (a.subject.name ?? '').localeCompare(b.subject.name ?? '')
            );
        // `canTake` depende só de `done`
        // oxlint-disable-next-line react-hooks/exhaustive-deps
    }, [pending, kind, size, unit, onlyAvailable, text, order, done]);
    const rows = requirements(data.user.workload).filter((row) => row.id !== 'mandatory');
    const filtered =
        kind !== 'todas' || size !== 'todas' || unit !== '' || onlyAvailable || text !== '';
    const clear = () => {
        setQuery('');
        setKind('todas');
        setSize('todas');
        setUnit('');
        setOnlyAvailable(false);
    };
    return (
        <div className="flex flex-col gap-3">
            {rows.length > 0 && (
                <Card size="sm" className="gap-1">
                    <dl className="divide-y divide-border px-3">
                        {rows.map((row) => (
                            <div
                                key={row.id}
                                className="flex items-baseline justify-between gap-3 py-2"
                            >
                                <dt className="text-sm text-muted-foreground">{row.label}</dt>
                                <dd className="text-sm font-medium tabular-nums">
                                    {row.pending > 0 ? `faltam ${hours(row.pending)}` : 'completas'}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </Card>
            )}
            <Input
                value={query}
                placeholder="Buscar pelo nome ou código"
                aria-label="Buscar optativa"
                onChange={(event) => setQuery(event.currentTarget.value)}
            />
            <TabFilter
                label="Tipo"
                value={kind}
                options={['todas', 'optativas', 'complementares'] as const}
                labels={{
                    todas: 'Todas',
                    optativas: 'Optativas',
                    complementares: 'Complementares'
                }}
                onChange={setKind}
            />
            <details className="rounded-2xl bg-card p-3 ring-1 ring-foreground/8">
                <summary className="cursor-pointer text-sm font-semibold">
                    Filtros avançados
                </summary>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <label className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Carga horária</span>
                        <select
                            className={select}
                            value={size}
                            onChange={(event) =>
                                setSize(
                                    SIZES.find((item) => item === event.currentTarget.value) ??
                                        'todas'
                                )
                            }
                        >
                            <option value="todas">Qualquer</option>
                            <option value="ate30">Até 30h</option>
                            <option value="60">De 31h a 89h</option>
                            <option value="90mais">90h ou mais</option>
                        </select>
                    </label>
                    <label className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Ordenar por</span>
                        <select
                            className={select}
                            value={order}
                            onChange={(event) =>
                                setOrder(
                                    ORDERS.find((item) => item === event.currentTarget.value) ??
                                        'nome'
                                )
                            }
                        >
                            <option value="nome">Nome</option>
                            <option value="horas">Maior carga</option>
                            <option value="codigo">Código</option>
                        </select>
                    </label>
                    <label className="col-span-2 flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">Unidade que oferece</span>
                        <select
                            className={select}
                            value={unit}
                            onChange={(event) => setUnit(event.currentTarget.value)}
                        >
                            <option value="">Todas as unidades</option>
                            {units.map((item) => (
                                <option key={item} value={item}>
                                    {titleCase(item)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="col-span-2 flex items-center gap-2">
                        <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={onlyAvailable}
                            onChange={(event) => setOnlyAvailable(event.currentTarget.checked)}
                        />
                        Só as que já posso cursar (pré-requisitos cumpridos)
                    </label>
                </div>
            </details>
            <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span aria-live="polite">{plural(list.length, 'resultado', 'resultados')}</span>
                {filtered && (
                    <Button variant="ghost" size="sm" onClick={clear}>
                        Limpar filtros
                    </Button>
                )}
            </div>
            <ListCard>
                {list.slice(0, 60).map(({ subject, kind: type }) => (
                    <div
                        key={subject.code}
                        className="flex items-baseline justify-between gap-3 py-2 text-sm"
                    >
                        <span className="min-w-0">
                            <span className="block wrap-anywhere">
                                {titleCase(subject.name ?? subject.code)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                                {type === 'optativas' ? 'Optativa' : 'Complementar'}
                                {subject.unit ? ` · ${titleCase(subject.unit.name)}` : ''}
                                {canTake(subject) ? '' : ' · falta pré-requisito'}
                            </span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                            {subject.code}
                            {subject.hours ? ` · ${hours(subject.hours)}` : ''}
                        </span>
                    </div>
                ))}
                {list.length === 0 && (
                    <p className="py-3 text-center text-sm text-muted-foreground">
                        Nenhuma optativa encontrada.
                    </p>
                )}
            </ListCard>
            {list.length > 60 && <Note>Mostrando 60 de {list.length}. Refine os filtros.</Note>}
            <Note>
                Lista das optativas e complementares da sua matriz que você ainda não concluiu. A
                oferta no semestre você confere no simulador de grades.
            </Note>
        </div>
    );
}

/* ---------------------------------------------------------------- Checklist */

export function ChecklistSection({ data }: { data: Ready }) {
    const store = useMemo(
        () => accountStore<string[]>(`graduation-checklist:${data.user.registration}`, []),
        [data.user.registration]
    );
    const checked = useSyncExternalStore(
        store.subscribe,
        store.getSnapshot,
        store.getServerSnapshot
    );
    const workload = data.user.workload;
    const autoDone = (kind: ChecklistAuto): boolean | null => {
        if (!workload) return null;
        const pending =
            kind === 'mandatory'
                ? workload.pending_mandatory
                : kind === 'optional'
                  ? workload.pending_optional
                  : workload.pending_complementary;
        return pending === 0;
    };
    const toggle = (id: string) => {
        const next = checked.includes(id)
            ? checked.filter((item) => item !== id)
            : [...checked, id];
        store.set(next);
        void flushLocalStorage().catch(() => {});
    };
    const items = CHECKLIST.flatMap((group) => group.items);
    const doneCount = items.filter((item) =>
        item.auto ? autoDone(item.auto) === true : checked.includes(item.id)
    ).length;
    return (
        <div className="flex flex-col gap-3">
            <Card className="gap-2 px-4">
                <p className="text-xs text-muted-foreground">Checklist de formatura</p>
                <p className="flex items-center gap-2 text-2xl font-semibold text-primary tabular-nums">
                    <GraduationCap className="size-6" aria-hidden="true" />
                    {doneCount}/{items.length}
                </p>
                <progress
                    className="h-2 w-full overflow-hidden rounded-full accent-primary"
                    value={doneCount}
                    max={items.length}
                    aria-label="Passos concluídos"
                />
            </Card>
            {CHECKLIST.map((group) => (
                <section key={group.id} className="flex flex-col gap-1">
                    <h2 className="px-1 text-sm font-semibold">{group.title}</h2>
                    {group.hint && <Note>{group.hint}</Note>}
                    <ListCard>
                        {group.items.map((item) => {
                            const auto = item.auto ? autoDone(item.auto) : undefined;
                            const isDone = item.auto ? auto === true : checked.includes(item.id);
                            return (
                                <label
                                    key={item.id}
                                    className="flex items-start gap-3 py-3 text-sm"
                                >
                                    {item.auto ? (
                                        <CheckCircle2
                                            className={cn(
                                                'mt-0.5 size-4 shrink-0',
                                                isDone ? 'text-primary' : 'text-muted-foreground/40'
                                            )}
                                            aria-hidden="true"
                                        />
                                    ) : (
                                        <input
                                            type="checkbox"
                                            className="mt-0.5 size-4 shrink-0 accent-primary"
                                            checked={isDone}
                                            onChange={() => toggle(item.id)}
                                        />
                                    )}
                                    <span className="min-w-0 flex-1">
                                        <span
                                            className={cn(
                                                'block',
                                                isDone && 'text-muted-foreground line-through'
                                            )}
                                        >
                                            {item.label}
                                        </span>
                                        {item.auto && (
                                            <span className="text-xs text-muted-foreground">
                                                Automático, pelo SIGAA:{' '}
                                                {auto === null
                                                    ? 'sem dado'
                                                    : auto
                                                      ? 'completo'
                                                      : 'ainda faltam horas'}
                                            </span>
                                        )}
                                    </span>
                                </label>
                            );
                        })}
                    </ListCard>
                </section>
            ))}
            {checked.length > 0 && (
                <Button
                    variant="outline"
                    className="self-start"
                    onClick={() => {
                        store.set([]);
                        void flushLocalStorage().catch(() => {});
                    }}
                >
                    Limpar marcações
                </Button>
            )}
            <Note>
                A lista é só um lembrete geral e fica guardada neste aparelho. Os requisitos do seu
                curso e os prazos de colação estão no calendário e no site do seu departamento.
            </Note>
        </div>
    );
}

/* ---------------------------------------------------------------- Meu ritmo */

export function MyPaceSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const history = useMemo(
        () => (data.history ? historyStatistics(data.history).hoursBySemester : []),
        [data.history]
    );
    const average = ownPace(history);
    const normal = useMemo(() => planFor(model, state, SCENARIOS[1].scenario), [model, state]);
    const mine = useMemo(
        () =>
            average === null
                ? null
                : planFor(model, state, { maxSubjects: 12, maxHours: average, failures: [] }),
        [model, state, average]
    );
    const needed =
        normal.remainingSemesters > 0
            ? Math.ceil(normal.remainingHours / normal.remainingSemesters)
            : 0;
    return (
        <div className="flex flex-col gap-3">
            {average === null || mine === null ? (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Ainda não há semestres com aprovações para calcular o seu ritmo.
                </p>
            ) : (
                <>
                    <Card className="gap-1 px-4">
                        <p className="text-xs text-muted-foreground">
                            Mantendo a sua média de aprovação
                        </p>
                        <p className="text-3xl font-semibold text-primary tabular-nums">
                            {mine.remainingSemesters > 0
                                ? projectedSemester(data.semester, mine.remainingSemesters)
                                : 'Sem pendências'}
                        </p>
                        <p className="text-sm text-muted-foreground">
                            Você foi aprovado em cerca de {hours(average)} por semestre. Com esse
                            ritmo, faltam {plural(mine.remainingSemesters, 'semestre', 'semestres')}
                            ; no ritmo normal do fluxo,{' '}
                            {plural(normal.remainingSemesters, 'semestre', 'semestres')}.
                        </p>
                    </Card>
                    {needed > 0 && (
                        <p className="rounded-xl bg-primary/10 p-3 text-sm">
                            Para formar no ritmo normal, a média precisa ser de cerca de{' '}
                            <strong>{hours(needed)}</strong> aprovadas por semestre
                            {average >= needed
                                ? ': a sua já alcança.'
                                : `: faltam ${hours(needed - average)} por semestre em relação à sua média.`}
                        </p>
                    )}
                    <PaceWhatIf data={data} average={average} />
                    <Card size="sm" className="gap-1">
                        <h2 className="px-3 pt-1 text-sm font-semibold">
                            Horas aprovadas por semestre
                        </h2>
                        <ul className="divide-y divide-border px-3 text-sm tabular-nums">
                            {history
                                .toReversed()
                                .slice(0, 8)
                                .map((item) => (
                                    <li
                                        key={item.semester}
                                        className="flex justify-between gap-2 py-1.5"
                                    >
                                        <span>{item.semester}</span>
                                        <span className="text-muted-foreground">
                                            {hours(item.hours)}
                                        </span>
                                    </li>
                                ))}
                        </ul>
                    </Card>
                </>
            )}
            <Note>A média usa os últimos 4 semestres com aprovação. {DISCLAIMER}</Note>
            <FlowLink
                data={data}
                to="estatisticas"
                label="Histórico completo nas estatísticas do fluxo"
            />
        </div>
    );
}

/* ---------------------------------------------------------------- Horas livres */

export function FreeHoursSection({ data }: { data: Ready }) {
    const { model, state } = data.planning;
    const plan = useMemo(() => planFor(model, state, SCENARIOS[1].scenario), [model, state]);
    const [extra, setExtra] = useState(0);
    const [mode, setMode] = useState<'igual' | 'inicio' | 'fim'>('igual');
    const semesters = plan.remainingSemesters + extra;
    const rows = freeHoursPlan(data.user.workload, semesters);
    const last = forecast(plan, data.semester).lastSemester;
    return (
        <div className="flex flex-col gap-3">
            <Note>
                Divide as horas de optativas e complementares que faltam pelos semestres até a
                formatura, para você não deixar tudo para o fim.
            </Note>
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="font-medium">Semestres até a formatura</span>
                <select
                    className={select}
                    value={String(extra)}
                    onChange={(event) => setExtra(Number(event.currentTarget.value))}
                >
                    {[0, 1, 2, 3, 4].map((count) => (
                        <option key={count} value={count}>
                            {plural(plan.remainingSemesters + count, 'semestre', 'semestres')}
                            {count === 0 ? ' (previsão do fluxo)' : ` (+${count})`}
                        </option>
                    ))}
                </select>
            </label>
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="font-medium">Como distribuir</span>
                <select
                    className={select}
                    value={mode}
                    onChange={(event) => {
                        const next = event.currentTarget.value;
                        if (next === 'igual' || next === 'inicio' || next === 'fim') setMode(next);
                    }}
                >
                    <option value="igual">Igual em todos os semestres</option>
                    <option value="inicio">Mais no começo, menos no fim</option>
                    <option value="fim">Menos no começo, mais no fim</option>
                </select>
            </label>
            {rows.length === 0 ? (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    O SIGAA não mostra horas de optativas ou complementares pendentes.
                </p>
            ) : (
                rows.map((row) => (
                    <Card key={row.id} className="gap-1 px-4" aria-live="polite">
                        <p className="text-xs text-muted-foreground">{row.label}</p>
                        <p className="text-2xl font-semibold text-primary tabular-nums">
                            {hours(row.perSemester)} por semestre
                        </p>
                        <p className="text-sm text-muted-foreground">
                            Faltam {hours(row.pending)} em{' '}
                            {plural(Math.max(1, semesters), 'semestre', 'semestres')}
                            {row.id === 'optional' &&
                                ` · cerca de ${plural(row.subjectsPerSemester, 'optativa', 'optativas')} de 60h por semestre`}
                            .
                        </p>
                        <ol className="mt-1 flex flex-wrap gap-1.5 text-xs tabular-nums">
                            {spread(row.pending, Math.max(1, semesters), mode).map(
                                (amount, index) => {
                                    const term = projectedSemester(data.semester, index + 1);
                                    return (
                                        <li
                                            key={term}
                                            className="rounded-full bg-muted px-2 py-0.5"
                                        >
                                            {term}: {hours(amount)}
                                        </li>
                                    );
                                }
                            )}
                        </ol>
                    </Card>
                ))
            )}
            {last && <Note>Previsão do fluxo obrigatório: {last}.</Note>}
            <FreeCreditsEstimator
                pendingOptionalHours={data.user.workload?.optional ?? undefined}
                pendingComplementaryHours={data.user.workload?.complementary ?? undefined}
            />
            <Note>{DISCLAIMER}</Note>
        </div>
    );
}

/* ---------------------------------------------------------------- Meu curso em números */

export function CourseNumbersSection({ data }: { data: Ready }) {
    const courseId = data.user.course?.id ?? 0;
    const query = useQuery({
        ...courseIndicatorsQueryOptions(courseId, data.matrix?.degree, data.matrix?.modality),
        enabled: courseId > 0
    });
    if (query.isPending) return <LoadingText>Buscando os números do curso...</LoadingText>;
    if (query.isError || !query.data)
        return (
            <ErrorCard
                message="Não foi possível carregar os números do curso."
                onRetry={() => query.refetch()}
            />
        );
    const rows = query.data.historical_metrics.toSorted((a, b) => b.ano - a.ano);
    // o ano fechado mais recente com ativos publicados (os mais antigos só trazem ingresso/formados)
    const closed = rows.filter((row) => !row.preliminar);
    const latest = closed.find((row) => row.matriculados != null) ?? closed[0] ?? rows[0] ?? null;
    if (!latest)
        return (
            <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                O DPO/UnB ainda não publicou números para o seu curso.
            </p>
        );
    const area = areaOf(latest);
    const tiles = [
        { label: 'Matriculados', value: formatIndicatorNumber(latest.matriculados) },
        entryUnreliable(latest) && area?.entrants
            ? {
                  label: `Ingressantes da área básica (${area.courses} cursos)`,
                  value: formatIndicatorNumber(area.entrants)
              }
            : {
                  label: 'Ingressantes',
                  value: entryUnreliable(latest) ? '—' : formatIndicatorNumber(latest.ingressantes)
              },
        { label: 'Formados', value: formatIndicatorNumber(latest.concluintes) },
        { label: 'Trancados', value: formatIndicatorNumber(latest.trancados) },
        {
            label:
                latest.taxa_sucesso == null && area?.rate != null
                    ? `Formados por 100 ingressantes (área de ${area.name})`
                    : 'Formados por 100 ingressantes',
            value: formatIndicatorPercent(latest.taxa_sucesso ?? area?.rate),
            tone: 'text-success'
        },
        {
            label: 'Taxa de evasão',
            value: formatIndicatorPercent(latest.taxa_evasao),
            tone: 'text-destructive'
        }
    ];
    return (
        <div className="flex flex-col gap-3">
            <Note>
                Números públicos do Anuário Estatístico do DPO/UnB para o seu curso; o ano fechado
                mais recente é {latest.ano}. Formados por 100 ingressantes compara os formados do
                ano com os ingressantes do mesmo ano (turmas diferentes), então não é taxa de
                sucesso de uma turma. Anos sem taxa de evasão não tiveram o desligamento publicado
                (os anos até 2019, lidos dos PDFs do Anuário, trazem só ingresso e formados), e o
                DPO muda as colunas de desligamento entre as edições.
            </Note>
            <div className="grid grid-cols-2 gap-2">
                {tiles.map((tile) => (
                    <Card key={tile.label} size="sm" className="gap-0.5 p-3">
                        <span className="text-xs text-muted-foreground">{tile.label}</span>
                        <span className={cn('text-2xl font-semibold tabular-nums', tile.tone)}>
                            {tile.value}
                        </span>
                    </Card>
                ))}
            </div>
            <CourseReading rows={closed} />
            {rows.some(entryUnreliable) && (
                <Note>
                    O curso tem ingresso conjunto (área básica): quem entra escolhe o curso depois,
                    então o DPO conta os ingressantes na área básica, não no curso. Os números de
                    ingresso e a razão formados por ingressante vêm da área inteira; o resto é do
                    seu curso.
                </Note>
            )}
            {rows.length > 0 && (
                <Card size="sm" className="gap-1">
                    <h2 className="px-3 pt-1 text-sm font-semibold">Ano a ano</h2>
                    <div className="overflow-x-auto px-3 pb-1">
                        <table className="w-full text-sm tabular-nums">
                            <caption className="sr-only">Números do curso por ano</caption>
                            <thead>
                                <tr className="text-left text-xs text-muted-foreground">
                                    <th className="py-1 pr-2 font-medium">Ano</th>
                                    <th className="py-1 pr-2 font-medium">Ingress.</th>
                                    <th className="py-1 pr-2 font-medium">Formados</th>
                                    <th className="py-1 pr-2 font-medium">Form./100 ingr.</th>
                                    <th className="py-1 font-medium">Evasão</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {rows.map((row) => (
                                    <tr key={row.ano}>
                                        <th
                                            scope="row"
                                            className="py-1.5 pr-2 text-left font-medium"
                                        >
                                            {row.ano}
                                            {row.preliminar && (
                                                <span className="block text-[10px] font-normal text-muted-foreground">
                                                    preliminar
                                                </span>
                                            )}
                                        </th>
                                        <td className="py-1.5 pr-2">
                                            {entryUnreliable(row)
                                                ? '—'
                                                : formatIndicatorNumber(row.ingressantes)}
                                        </td>
                                        <td className="py-1.5 pr-2">
                                            {formatIndicatorNumber(row.concluintes)}
                                        </td>
                                        <td className="py-1.5 pr-2">
                                            {formatIndicatorPercent(row.taxa_sucesso)}
                                        </td>
                                        <td className="py-1.5">
                                            {formatIndicatorPercent(row.taxa_evasao)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
            <Note>
                Para comparar com a sua própria situação, abra &quot;Comparar com a minha
                turma&quot;.
            </Note>
        </div>
    );
}

interface IndicatorRow {
    ano: number;
    ingressantes?: number | null;
    matriculados?: number | null;
    confiavel?: boolean;
    concluintes?: number | null;
    taxa_sucesso?: number | null;
    taxa_evasao?: number | null;
}

const mean = (values: number[]) =>
    values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

const trend = (values: number[], goodWhenUp: boolean) => {
    if (values.length < 2) return null;
    const delta = (values.at(-1) ?? 0) - (values.at(-2) ?? 0);
    if (Math.abs(delta) < 0.5) return { text: 'estável', tone: 'text-muted-foreground' };
    const better = goodWhenUp ? delta > 0 : delta < 0;
    return {
        text: `${delta > 0 ? 'subiu' : 'caiu'} ${Math.abs(delta).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} p.p. no último ano`,
        tone: better ? 'text-success' : 'text-destructive'
    };
};

/** Leitura dos anos que fecham: médias, tendência e barras de sucesso e evasão por ano. */
function CourseReading({ rows }: { rows: IndicatorRow[] }) {
    const ordered = rows.toSorted((a, b) => a.ano - b.ano);
    const series = (key: 'taxa_sucesso' | 'taxa_evasao') =>
        ordered.flatMap((row) => (typeof row[key] === 'number' ? [row[key]] : []));
    const success = series('taxa_sucesso');
    const dropout = series('taxa_evasao');
    if (ordered.length < 2 && success.length === 0 && dropout.length === 0) return null;
    const lines = [
        {
            label: 'Formados por 100 ingressantes, em média',
            value: mean(success),
            trend: trend(success, true)
        },
        {
            label: 'Evasão média',
            value: mean(dropout),
            trend: trend(dropout, false)
        }
    ];
    // soma de formados sobre soma de ingressantes nos anos que fecham (média ponderada pelo tamanho)
    const paired = ordered.filter(
        (row) => !entryUnreliable(row) && row.ingressantes && row.concluintes != null
    );
    const entrantsTotal = paired.reduce((total, row) => total + (row.ingressantes ?? 0), 0);
    const ratio =
        entrantsTotal > 0
            ? (paired.reduce((total, row) => total + (row.concluintes ?? 0), 0) / entrantsTotal) *
              100
            : null;
    return (
        <Card size="sm" className="gap-2 p-3">
            <h2 className="text-sm font-semibold">Leitura dos anos disponíveis</h2>
            <ul className="flex flex-col gap-1 text-sm">
                {lines.map((line) =>
                    line.value === null ? null : (
                        <li key={line.label} className="flex flex-wrap justify-between gap-x-2">
                            <span>
                                {line.label}:{' '}
                                <strong className="tabular-nums">
                                    {formatIndicatorPercent(line.value)}
                                </strong>
                            </span>
                            {line.trend && (
                                <span className={cn('text-xs', line.trend.tone)}>
                                    {line.trend.text}
                                </span>
                            )}
                        </li>
                    )
                )}
                {ratio !== null && (
                    <li className="text-sm">
                        Formados por 100 ingressantes no período todo:{' '}
                        <strong className="tabular-nums">{formatIndicatorPercent(ratio)}</strong>
                    </li>
                )}
            </ul>
            <div className="flex flex-col gap-1.5" aria-hidden="true">
                {ordered.map((row) => (
                    <div key={row.ano} className="flex items-center gap-2 text-xs tabular-nums">
                        <span className="w-9 shrink-0 text-muted-foreground">{row.ano}</span>
                        <span className="flex h-3 flex-1 flex-col justify-between gap-0.5">
                            <span
                                className="h-1.5 rounded-full bg-success"
                                style={{ width: `${Math.min(100, row.taxa_sucesso ?? 0)}%` }}
                            />
                            <span
                                className="h-1.5 rounded-full bg-destructive"
                                style={{ width: `${Math.min(100, row.taxa_evasao ?? 0)}%` }}
                            />
                        </span>
                    </div>
                ))}
            </div>
            <p className="text-xs text-muted-foreground">
                Barras: <span className="text-success">verde</span> são os formados por 100
                ingressantes e <span className="text-destructive">vermelha</span> a de evasão. Anos
                de ingresso conjunto ficam sem a barra verde.
            </p>
        </Card>
    );
}

/** "E se eu mudar o ritmo?": a formatura em cada ritmo, a partir da média de aprovação do aluno. */
function PaceWhatIf({ data, average }: { data: Ready; average: number }) {
    const { model, state } = data.planning;
    const rows = useMemo(() => {
        const options = [
            { label: 'Metade do seu ritmo', hours: Math.round(average / 2) },
            { label: 'Um pouco menos (−1 matéria)', hours: Math.max(30, average - 60) },
            { label: 'Seu ritmo atual', hours: average },
            { label: 'Um pouco mais (+1 matéria)', hours: average + 60 },
            { label: 'Dobro do seu ritmo', hours: average * 2 }
        ];
        return options.map((option) => {
            const plan = planFor(model, state, {
                maxSubjects: 12,
                maxHours: option.hours,
                failures: []
            });
            return Object.assign(option, {
                semesters: plan.remainingSemesters,
                last:
                    plan.remainingSemesters > 0
                        ? projectedSemester(data.semester, plan.remainingSemesters)
                        : null
            });
        });
    }, [model, state, average, data.semester]);
    return (
        <Card size="sm" className="gap-1">
            <h2 className="px-3 pt-1 text-sm font-semibold">E se eu mudar o ritmo?</h2>
            <ul className="divide-y divide-border px-3 text-sm">
                {rows.map((row) => (
                    <li key={row.label} className="flex justify-between gap-3 py-1.5">
                        <span className="min-w-0">
                            {row.label}
                            <span className="block text-xs text-muted-foreground">
                                cerca de {hours(row.hours)} por semestre
                            </span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                            {row.last ?? 'sem pendências'}
                            <span className="block text-xs text-muted-foreground">
                                {plural(row.semesters, 'semestre', 'semestres')}
                            </span>
                        </span>
                    </li>
                ))}
            </ul>
        </Card>
    );
}

/** Reparte as horas pelos semestres em múltiplos de 15h; o resto vai para o semestre de maior peso. */
function spread(total: number, count: number, mode: 'igual' | 'inicio' | 'fim'): number[] {
    const weights = Array.from({ length: count }, (_, index) =>
        mode === 'igual' ? 1 : mode === 'inicio' ? count - index : index + 1
    );
    const sum = weights.reduce((acc, weight) => acc + weight, 0);
    const amounts = weights.map((weight) => Math.floor((total * weight) / sum / 15) * 15);
    const rest = total - amounts.reduce((acc, amount) => acc + amount, 0);
    const heaviest = weights.indexOf(Math.max(...weights));
    amounts[heaviest] = (amounts[heaviest] ?? 0) + rest;
    return amounts;
}
