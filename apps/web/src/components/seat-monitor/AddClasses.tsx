/**
 * Escolha das turmas. Toda a oferta do semestre é baixada e filtrada no aparelho: o servidor não
 * vê o que você procura, nem seu curso nem seu histórico (que só vai para as recomendações, como
 * na Busca, e não é guardado).
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Plus, Search, Sparkles } from 'lucide-react';
import { useId, useMemo, useState, useSyncExternalStore } from 'react';

import type { Offer, OfferClass, OfferSubject, Watched } from '#/lib/seat-monitor';

import { ErrorCard, StaleDataNotice } from '#/components/ErrorState';
import { LoadingText } from '#/components/LoadingText';
import { SearchField } from '#/components/SearchField';
import { Badge } from '#/components/ui/badge';
import { Button, buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Checkbox } from '#/components/ui/checkbox';
import { flowTarget } from '#/lib/curriculum/target';
import { schedulePlans } from '#/lib/planned-schedule';
import { plural } from '#/lib/plural';
import { WEEKDAYS_SHORT, describeSchedule, parseSchedule } from '#/lib/schedule';
import { classId, request } from '#/lib/seat-monitor';
import { cn } from '#/lib/shadcn';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { meQueryOptions } from '#/queries/me';
import {
    classroomHistory,
    reasonLabel,
    recommendationsQueryOptions
} from '#/queries/recommendations';
import { useCompletedSubjects } from '#/queries/settings';
import { approvedCodes } from '#/queries/subjects';

type Source = 'search' | 'recommended' | 'simulator';
const SHIFTS = ['', 'M', 'T', 'N'] as const;
const ORDERS = ['relevance', 'name', 'free'] as const;
type Shift = (typeof SHIFTS)[number];
type Order = (typeof ORDERS)[number];

const PAGE = 20;
const EMPTY_PLANS = { active: '', plans: [] };

const fold = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().trim();

const title = (text: string) =>
    text
        .toLocaleLowerCase('pt-BR')
        .replace(
            /(^|\s)(\p{L})/gu,
            (_, space: string, letter: string) => space + letter.toUpperCase()
        )
        .replace(/\s(De|Da|Do|Das|Dos|E|Em|À|A|O|Para)\s/g, (word) => word.toLowerCase())
        .replace(/\b(Ii|Iii|Iv)\b/g, (roman) => roman.toUpperCase());

const professorsOf = (item: OfferClass) =>
    item.professors.map(title).join(', ') || 'Docente a definir';

/** `35M12(BSA N AT 19/41) 2M12(PJC BT 036)` -> `BSA N AT 19/41 · PJC BT 036`. */
const roomsOf = (room: string) => {
    const inside = [...room.matchAll(/\(([^()]+)\)/g)].map((match) => match[1].trim());
    return inside.length ? [...new Set(inside)].join(' · ') : room;
};

interface Ranked {
    subject: OfferSubject;
    /** menor vem primeiro */
    order: number;
    tag?: string;
    reasons: string[];
}

export function AddClasses({
    semester,
    watched,
    max,
    onToggle
}: {
    semester: string;
    watched: readonly Watched[];
    max: number;
    onToggle: (item: Watched) => void;
}) {
    const [source, setSource] = useState<Source>('search');
    const offer = useQuery({
        queryKey: ['seat-monitor', 'offer', semester],
        queryFn: () => request<Offer>('/offer'),
        staleTime: 5 * 60_000,
        gcTime: 5 * 60_000
    });
    const { data: user } = useQuery(meQueryOptions);
    const history = useQuery({ ...allClassroomsQueryOptions, enabled: Boolean(user) });
    const { codes: completed } = useCompletedSubjects();
    const done = useMemo(
        () => new Set([...approvedCodes(history.data ?? []), ...completed]),
        [history.data, completed]
    );
    const recommendations = useQuery({
        ...recommendationsQueryOptions([...completed], classroomHistory(history.data), semester),
        enabled: user?.level === 'Graduação' && (history.data !== undefined || history.isError)
    });
    const courseId = user?.course?.id ?? 0;
    const { entrySemester, totalWorkload } = flowTarget(user, courseId);
    const curriculum = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester ?? '', undefined, totalWorkload),
        enabled: Boolean(courseId && entrySemester)
    });
    const course = useMemo(
        () =>
            new Set(
                curriculum.data
                    ? [
                          ...curriculum.data.periods.flatMap((period) => period.subjects),
                          ...curriculum.data.complementary
                      ].flatMap((subject) =>
                          // matriz antiga: as turmas saem no código que hoje vale pela matéria
                          [subject, ...(subject.offered_as ?? [])].map((item) => item.code)
                      )
                    : []
            ),
        [curriculum.data]
    );
    const recommended = useMemo(
        () =>
            new Map(
                (recommendations.data ?? []).map((subject, index) => [
                    subject.code,
                    {
                        index,
                        reasons: (subject.recommendation?.reasons ?? [])
                            .slice(0, 2)
                            .map(reasonLabel)
                    }
                ])
            ),
        [recommendations.data]
    );

    const picked = new Set(watched.map(classId));
    const full = watched.length >= max;

    if (offer.isPending)
        return <LoadingText className="justify-center">Carregando a oferta...</LoadingText>;
    if (offer.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível carregar a oferta."
                onRetry={() => void offer.refetch()}
            />
        );
    if (offer.data.subjects.length === 0)
        return (
            <Card className="gap-1 p-4 text-sm">
                <p className="font-medium">A oferta de {semester} ainda não saiu.</p>
                <p className="text-muted-foreground">
                    Assim que o SIGAA publicar as turmas, elas aparecem aqui.
                </p>
            </Card>
        );

    const shared = { picked, full, onToggle };
    return (
        <div className="flex flex-col gap-3">
            {offer.isError && <StaleDataNotice subject="a oferta" />}
            <fieldset className="grid min-w-0 grid-cols-3 gap-1 rounded-xl bg-muted/50 p-1">
                <legend className="sr-only">De onde escolher</legend>
                {(
                    [
                        ['search', 'Buscar', Search],
                        ['recommended', 'Para você', Sparkles],
                        ['simulator', 'Do simulador', Plus]
                    ] as const
                ).map(([key, label, Icon]) => (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={source === key}
                        onClick={() => setSource(key)}
                        className={cn(
                            'flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium',
                            source === key ? 'bg-card shadow-card' : 'text-muted-foreground'
                        )}
                    >
                        <Icon className="size-3.5" aria-hidden="true" />
                        {label}
                    </button>
                ))}
            </fieldset>
            {full && (
                <p className="px-1 text-xs text-warning">
                    Você chegou ao limite de {max} turmas. Remova uma para escolher outra.
                </p>
            )}
            {source === 'simulator' ? (
                <FromSimulator semester={semester} offer={offer.data.subjects} {...shared} />
            ) : (
                <SearchList
                    key={source}
                    onlyRecommended={source === 'recommended'}
                    subjects={offer.data.subjects}
                    recommended={recommended}
                    course={course}
                    done={done}
                    loadingRecommendations={recommendations.isFetching}
                    graduate={user?.level === 'Graduação'}
                    {...shared}
                />
            )}
        </div>
    );
}

interface Shared {
    picked: Set<string>;
    full: boolean;
    onToggle: (item: Watched) => void;
}

function SearchList({
    onlyRecommended,
    subjects,
    recommended,
    course,
    done,
    loadingRecommendations,
    graduate,
    ...shared
}: Shared & {
    onlyRecommended: boolean;
    subjects: OfferSubject[];
    recommended: Map<string, { index: number; reasons: string[] }>;
    course: Set<string>;
    done: Set<string>;
    loadingRecommendations: boolean;
    graduate: boolean;
}) {
    const [query, setQuery] = useState('');
    const [unit, setUnit] = useState('');
    const [shift, setShift] = useState<Shift>('');
    const [onlyCourse, setOnlyCourse] = useState(false);
    const [hideDone, setHideDone] = useState(true);
    const [onlyFull, setOnlyFull] = useState(false);
    const [noClash, setNoClash] = useState(false);
    const [days, setDays] = useState<number[]>([]);
    const [order, setOrder] = useState<Order>('relevance');
    const plans = useSyncExternalStore(
        schedulePlans.subscribe,
        schedulePlans.getSnapshot,
        () => EMPTY_PLANS
    );
    const busyTimes = useMemo(
        () =>
            (plans.plans.find((plan) => plan.id === plans.active)?.items ?? []).flatMap((item) =>
                parseSchedule(item.schedule).map(({ weekday, start, end }) => ({
                    weekday,
                    start,
                    end,
                    code: item.code
                }))
            ),
        [plans]
    );
    const [limit, setLimit] = useState(PAGE);

    const units = useMemo(
        () => [...new Set(subjects.flatMap((s) => (s.unit ? [s.unit] : [])))].toSorted(),
        [subjects]
    );

    const results = useMemo(() => {
        const words = fold(query).split(/\s+/).filter(Boolean);
        const ranked: Ranked[] = [];
        for (const subject of subjects) {
            const hint = recommended.get(subject.code);
            if (onlyRecommended && !hint) continue;
            if (unit && subject.unit !== unit) continue;
            if (onlyCourse && !course.has(subject.code)) continue;
            if (hideDone && done.has(subject.code)) continue;
            const head = fold(`${subject.code} ${subject.name}`);
            const classes = subject.classes.filter((item) => {
                if (shift && !new RegExp(`\\d${shift}\\d`).test(item.schedule ?? '')) return false;
                if (onlyFull && (item.occupied ?? 0) < (item.vacancies ?? 0)) return false;
                const times = parseSchedule(item.schedule);
                // só turmas cujos dias todos estão entre os marcados
                if (
                    days.length &&
                    (!times.length || times.some((time) => !days.includes(time.weekday)))
                )
                    return false;
                if (
                    noClash &&
                    times.some((time) =>
                        busyTimes.some(
                            (other) =>
                                other.code !== subject.code &&
                                other.weekday === time.weekday &&
                                other.start < time.end &&
                                time.start < other.end
                        )
                    )
                )
                    return false;
                // cada palavra pode estar no nome, no código, na turma ou no professor
                const text = `${head} turma ${fold(item.number)} ${fold(professorsOf(item))}`;
                return words.every((word) => text.includes(word));
            });
            if (classes.length === 0) continue;
            // exato primeiro; depois recomendadas, do curso e o resto
            const exact = fold(subject.code) === fold(query) ? -2 : 0;
            const starts = words.length && fold(subject.name).startsWith(words[0]) ? -0.5 : 0;
            const group = hint ? hint.index / 10_000 : course.has(subject.code) ? 1 : 2;
            ranked.push({
                subject: { ...subject, classes },
                order: exact + starts + group,
                tag: hint ? 'Recomendada' : course.has(subject.code) ? 'Do seu curso' : undefined,
                reasons: hint?.reasons ?? []
            });
        }
        const free = ({ subject }: Ranked) =>
            subject.classes.reduce(
                (total, item) => total + Math.max(0, (item.vacancies ?? 0) - (item.occupied ?? 0)),
                0
            );
        return ranked.toSorted((a, b) => {
            const first =
                order === 'free'
                    ? free(b) - free(a)
                    : order === 'relevance'
                      ? a.order - b.order
                      : 0;
            return first || a.subject.name.localeCompare(b.subject.name);
        });
    }, [
        subjects,
        recommended,
        onlyRecommended,
        unit,
        onlyCourse,
        hideDone,
        course,
        done,
        query,
        shift,
        onlyFull,
        noClash,
        busyTimes,
        days,
        order
    ]);

    if (onlyRecommended && recommended.size === 0)
        return (
            <Card className="p-4 text-sm text-muted-foreground">
                {loadingRecommendations
                    ? 'Calculando suas recomendações...'
                    : graduate
                      ? 'Nenhuma recomendação para este semestre.'
                      : 'As recomendações usam seu histórico: entre com o SIGAA (graduação) para vê-las.'}
            </Card>
        );

    const reset = () => setLimit(PAGE);
    return (
        <div className="flex flex-col gap-3">
            <SearchField
                value={query}
                onChange={(event) => {
                    setQuery(event.target.value);
                    reset();
                }}
                placeholder="Matéria, código, turma ou professor"
                aria-label="Buscar turmas"
            />
            <div className="grid grid-cols-2 gap-2">
                <Select
                    label="Unidade"
                    value={unit}
                    onChange={(value) => {
                        setUnit(value);
                        reset();
                    }}
                    options={[['', 'Todas as unidades'], ...units.map((u) => [u, u] as const)]}
                />
                <Select
                    label="Turno"
                    value={shift}
                    onChange={(value) => {
                        setShift(SHIFTS.find((item) => item === value) ?? '');
                        reset();
                    }}
                    options={[
                        ['', 'Qualquer turno'],
                        ['M', 'Manhã'],
                        ['T', 'Tarde'],
                        ['N', 'Noite']
                    ]}
                />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 px-1 text-xs">
                <Filter label="Só do meu curso" checked={onlyCourse} onChange={setOnlyCourse} />
                <Filter
                    label="Ocultar as que já cursei"
                    checked={hideDone}
                    onChange={setHideDone}
                />
                <Filter label="Só turmas lotadas" checked={onlyFull} onChange={setOnlyFull} />
                {busyTimes.length > 0 && (
                    <Filter
                        label="Sem choque com a minha grade"
                        checked={noClash}
                        onChange={setNoClash}
                    />
                )}
            </div>
            <fieldset className="flex flex-wrap items-center gap-1 px-1" aria-label="Dias">
                <span className="mr-1 text-xs text-muted-foreground">Só nos dias</span>
                {[1, 2, 3, 4, 5, 6].map((day) => (
                    <button
                        key={day}
                        type="button"
                        aria-pressed={days.includes(day)}
                        onClick={() => {
                            setDays(
                                days.includes(day) ? days.filter((d) => d !== day) : [...days, day]
                            );
                            reset();
                        }}
                        className="rounded-lg bg-muted/60 px-2 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    >
                        {WEEKDAYS_SHORT[day]}
                    </button>
                ))}
            </fieldset>
            <Select
                label="Ordem"
                value={order}
                onChange={(value) => setOrder(ORDERS.find((item) => item === value) ?? 'relevance')}
                options={[
                    ['relevance', 'Ordem: mais relevantes'],
                    ['name', 'Ordem: nome'],
                    ['free', 'Ordem: com mais vagas']
                ]}
            />
            <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                {results.length === 0
                    ? 'Nenhuma matéria com esses filtros.'
                    : plural(results.length, 'matéria', 'matérias')}
            </p>
            <ul className="flex flex-col gap-3">
                {results.slice(0, limit).map((entry) => (
                    <SubjectCard key={entry.subject.code} {...entry} {...shared} />
                ))}
            </ul>
            {results.length > limit && (
                <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
                    Mostrar mais
                </Button>
            )}
        </div>
    );
}

function Select({
    label,
    value,
    onChange,
    options
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: readonly (readonly [string, string])[];
}) {
    return (
        <select
            aria-label={label}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="h-9 rounded-lg border border-input bg-card px-2 text-sm"
        >
            {options.map(([key, text]) => (
                <option key={key} value={key}>
                    {text}
                </option>
            ))}
        </select>
    );
}

function Filter({
    label,
    checked,
    onChange
}: {
    label: string;
    checked: boolean;
    onChange: (value: boolean) => void;
}) {
    const id = useId();
    return (
        <span className="flex items-center gap-1.5">
            <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
            <label htmlFor={id} className="cursor-pointer">
                {label}
            </label>
        </span>
    );
}

function SubjectCard({
    subject,
    tag,
    reasons,
    picked,
    full,
    onToggle,
    visible = 4
}: Shared & Omit<Ranked, 'order'> & { visible?: number }) {
    const [all, setAll] = useState(false);
    const name = title(subject.name);
    const anyId = classId({ code: subject.code, number: '' });
    const classes = all ? subject.classes : subject.classes.slice(0, visible);
    return (
        <li className="overflow-hidden rounded-2xl bg-card shadow-card ring-1 ring-foreground/8">
            <div className="flex flex-col gap-1 border-b border-border px-4 py-3">
                <div className="flex items-start gap-2">
                    <h3 className="flex-1 text-sm font-semibold">{name}</h3>
                    {tag && (
                        <Badge
                            className={
                                tag === 'Recomendada'
                                    ? 'bg-primary/10 text-primary'
                                    : 'bg-info/10 text-info'
                            }
                        >
                            {tag}
                        </Badge>
                    )}
                </div>
                <p className="text-xs text-muted-foreground">
                    {subject.code}
                    {subject.unit && ` · ${subject.unit}`}
                    {reasons.length > 0 && ` · ${reasons.join(' · ')}`}
                </p>
            </div>
            <ul className="divide-y divide-border">
                {classes.map((item) => {
                    const target = {
                        code: subject.code,
                        number: item.number,
                        name,
                        on: true
                    };
                    const added = picked.has(classId(target));
                    const free = (item.vacancies ?? 0) - (item.occupied ?? 0);
                    return (
                        <li key={item.number} className="flex flex-col gap-2 px-4 py-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium">Turma {item.number}</span>
                                {item.vacancies !== null && (
                                    <Badge
                                        className={
                                            free > 0
                                                ? 'bg-primary/10 text-primary'
                                                : 'bg-destructive/10 text-destructive'
                                        }
                                    >
                                        {free > 0
                                            ? `${free} ${free === 1 ? 'vaga' : 'vagas'}`
                                            : 'Lotada'}{' '}
                                        · {item.occupied}/{item.vacancies}
                                    </Badge>
                                )}
                            </div>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                                <span className="block text-foreground">{professorsOf(item)}</span>
                                <span className="block">
                                    {describeSchedule(item.schedule) ?? 'Horário a definir'}
                                </span>
                                {item.room && <span className="block">{roomsOf(item.room)}</span>}
                            </p>
                            <Button
                                size="sm"
                                variant={added ? 'secondary' : 'outline'}
                                className="self-start"
                                disabled={!added && full}
                                aria-pressed={added}
                                aria-label={`${added ? 'Remover' : 'Acompanhar'} ${subject.code} turma ${item.number}`}
                                onClick={() => onToggle(target)}
                            >
                                {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                                {added ? 'Acompanhando' : 'Acompanhar'}
                            </Button>
                        </li>
                    );
                })}
            </ul>
            <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2">
                {subject.classes.length > visible && (
                    <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>
                        {all ? 'Mostrar menos' : `Ver as ${subject.classes.length} turmas`}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={!picked.has(anyId) && full}
                    onClick={() => onToggle({ code: subject.code, number: '', name, on: true })}
                >
                    {picked.has(anyId)
                        ? 'Parar de acompanhar qualquer turma'
                        : 'Avisar em qualquer turma'}
                </Button>
            </div>
        </li>
    );
}

function FromSimulator({
    semester,
    offer,
    ...shared
}: Shared & { semester: string; offer: OfferSubject[] }) {
    const { plans } = useSyncExternalStore(
        schedulePlans.subscribe,
        schedulePlans.getSnapshot,
        () => EMPTY_PLANS
    );
    const byCode = new Map(offer.map((subject) => [subject.code, subject]));
    const found = plans
        .map(({ id, name, items }) => ({
            id,
            name,
            subjects: items.flatMap((item) => {
                const subject = byCode.get(item.code);
                const match = subject?.classes.find((c) => c.number === item.number);
                return subject && match && item.semester === semester
                    ? [{ ...subject, classes: [match] }]
                    : [];
            })
        }))
        .filter((plan) => plan.subjects.length > 0);

    if (found.length === 0)
        return (
            <Card className="gap-2 p-4 text-sm">
                <p className="font-medium">Nenhuma grade de {semester} no simulador.</p>
                <p className="text-muted-foreground">
                    Monte uma grade desse semestre no simulador e volte aqui para puxar as turmas.
                </p>
                <Link to="/simulador" className={buttonVariants({ variant: 'outline' })}>
                    Abrir o simulador de grade
                </Link>
            </Card>
        );
    return (
        <div className="flex flex-col gap-4">
            {found.map((plan) => (
                <section key={plan.id} className="flex flex-col gap-2">
                    <h3 className="px-1 text-sm font-semibold">{plan.name}</h3>
                    <ul className="flex flex-col gap-3">
                        {plan.subjects.map((subject) => (
                            <SubjectCard
                                key={subject.code}
                                subject={subject}
                                reasons={[]}
                                {...shared}
                            />
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}
