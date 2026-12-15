import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';

import { ErrorCard } from '#/components/ErrorState';
import { type Ready, fold, hours, Note, plural } from '#/components/graduation/Sections';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { ListCard } from '#/components/ListCard';
import { LoadingText } from '#/components/LoadingText';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import {
    type Credit,
    type EquivalenceMap,
    buildCredits,
    bySubject,
    matchCourses
} from '#/lib/equivalences';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import { equivalencesQueryOptions } from '#/queries/equivalences';

type View = 'curso' | 'materia' | 'meu';
const VIEWS: View[] = ['curso', 'materia', 'meu'];
type Sort = 'horas' | 'materias' | 'nome';
const SORTS: Sort[] = ['horas', 'materias', 'nome'];
const field = 'h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm';
const PAGE = 25;

function why(credit: Credit, names: ReadonlyMap<string, string>): string {
    const from = credit.from.map((code) => titleCase(names.get(code) ?? code)).join(' e ');
    if (credit.kind === 'igual') return 'a mesma matéria que você já fez';
    if (credit.kind === 'inversa')
        return `${from} cita esta como equivalente, mas o cadastro não volta: confira`;
    return credit.depth > 1 ? `equivale, em cadeia, a ${from}` : `equivale a ${from}`;
}

export function EquivalenceMapView({ data, graph }: { data: Ready; graph: EquivalenceMap }) {
    const [view, setView] = useState<View>('curso');
    const [chain, setChain] = useState('3');
    const [query, setQuery] = useState('');
    const [unit, setUnit] = useState('');
    const [sort, setSort] = useState<Sort>('horas');
    const [hideOwn, setHideOwn] = useState(true);
    const [shown, setShown] = useState(PAGE);
    const ownCourse = data.user.course?.id ?? null;
    const completed = useMemo(() => [...data.completedCodes], [data.completedCodes]);
    const names = useMemo(
        () => new Map(graph.subjects.map((subject) => [subject.code, subject.name])),
        [graph]
    );
    const credits = useMemo(
        () => buildCredits(graph.subjects, completed, Number(chain)),
        [graph, completed, chain]
    );
    const matches = useMemo(() => matchCourses(graph, credits), [graph, credits]);
    const text = fold(query);
    const units = useMemo(
        () =>
            [
                ...new Set(
                    matches.flatMap((match) => (match.course.unit ? [match.course.unit] : []))
                )
            ].toSorted((a, b) => a.localeCompare(b)),
        [matches]
    );
    const list = useMemo(
        () =>
            matches
                .filter((match) => !hideOwn || match.course.id !== ownCourse)
                .filter((match) => !unit || match.course.unit === unit)
                .filter((match) => !text || fold(match.course.name).includes(text))
                .toSorted((a, b) =>
                    sort === 'materias'
                        ? b.credits.length - a.credits.length || b.hours - a.hours
                        : sort === 'nome'
                          ? a.course.name.localeCompare(b.course.name)
                          : b.hours - a.hours
                ),
        [matches, hideOwn, ownCourse, unit, text, sort]
    );
    const equivalent = useMemo(
        () => [...credits.values()].filter((credit) => credit.kind !== 'igual').length,
        [credits]
    );
    const subjects = useMemo(() => {
        const rows = bySubject(graph, credits, completed)
            .filter((row) => row.rendered.length > 0 || row.courses.length > 1)
            .filter(
                (row) => !text || fold(`${row.subject.name} ${row.subject.code}`).includes(text)
            )
            .toSorted(
                (a, b) =>
                    b.courses.length - a.courses.length ||
                    a.subject.name.localeCompare(b.subject.name)
            );
        return rows;
    }, [graph, credits, completed, text]);
    const covered = useMemo(() => {
        const { model, state } = data.planning;
        return model.subjects
            .filter((subject) => state(subject) !== 'completed')
            .flatMap((subject) => {
                const credit = credits.get(subject.code);
                return credit && credit.kind !== 'igual' ? [{ subject, credit }] : [];
            });
    }, [data.planning, credits]);
    const courseName = new Map(graph.courses.map((course) => [course.id, course]));

    return (
        <div className="flex flex-col gap-3">
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-sm ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p className="text-muted-foreground">
                    O cruzamento é feito <strong>neste aparelho</strong>: baixamos só o cadastro
                    público de equivalências e comparamos com o seu histórico. Nada seu é enviado.
                </p>
            </Card>
            <div className="grid grid-cols-3 gap-2 text-center">
                {[
                    { label: 'Matérias feitas', value: String(completed.length) },
                    { label: 'Com equivalentes', value: String(equivalent) },
                    { label: 'Cursos que aproveitam', value: String(matches.length) }
                ].map((item) => (
                    <Card key={item.label} size="sm" className="gap-0 p-2">
                        <span className="text-xs text-muted-foreground">{item.label}</span>
                        <span className="text-xl font-semibold text-primary tabular-nums">
                            {item.value}
                        </span>
                    </Card>
                ))}
            </div>
            <TabFilter
                label="Ver"
                value={view}
                options={VIEWS}
                labels={{ curso: 'Por curso', materia: 'Por matéria', meu: 'No meu curso' }}
                onChange={(value) => {
                    setView(value);
                    setShown(PAGE);
                }}
            />
            <label className="flex flex-col gap-1 px-1 text-sm">
                <span className="text-xs text-muted-foreground">Quais equivalências contar</span>
                <select
                    className={field}
                    value={chain}
                    onChange={(event) => setChain(event.currentTarget.value)}
                >
                    <option value="1">Só as diretas (A vale por B)</option>
                    <option value="2">Diretas e uma em cadeia</option>
                    <option value="3">Todas, inclusive equivalência de equivalência</option>
                </select>
            </label>

            {view !== 'meu' && (
                <Input
                    value={query}
                    placeholder={view === 'curso' ? 'Buscar curso' : 'Buscar matéria'}
                    aria-label={view === 'curso' ? 'Buscar curso' : 'Buscar matéria'}
                    onChange={(event) => {
                        setQuery(event.currentTarget.value);
                        setShown(PAGE);
                    }}
                />
            )}

            {view === 'curso' && (
                <>
                    <div className="grid grid-cols-2 gap-3 px-1 text-sm">
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-muted-foreground">Unidade</span>
                            <select
                                className={field}
                                value={unit}
                                onChange={(event) => setUnit(event.currentTarget.value)}
                            >
                                <option value="">Todas</option>
                                {units.map((item) => (
                                    <option key={item} value={item}>
                                        {item}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="text-xs text-muted-foreground">Ordenar por</span>
                            <select
                                className={field}
                                value={sort}
                                onChange={(event) =>
                                    setSort(
                                        SORTS.find((item) => item === event.currentTarget.value) ??
                                            'horas'
                                    )
                                }
                            >
                                <option value="horas">Mais horas aproveitadas</option>
                                <option value="materias">Mais matérias</option>
                                <option value="nome">Nome do curso</option>
                            </select>
                        </label>
                        <label className="col-span-2 flex items-center gap-2">
                            <input
                                type="checkbox"
                                className="size-4 accent-primary"
                                checked={hideOwn}
                                onChange={(event) => setHideOwn(event.currentTarget.checked)}
                            />
                            Esconder o meu curso
                        </label>
                    </div>
                    <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                        {plural(list.length, 'curso', 'cursos')}
                    </p>
                    {list.slice(0, shown).map((match) => (
                        <details
                            key={match.course.id}
                            className="rounded-2xl bg-card p-3 ring-1 ring-foreground/8"
                        >
                            <summary className="cursor-pointer">
                                <span className="font-medium">{titleCase(match.course.name)}</span>
                                <span className="block text-xs text-muted-foreground">
                                    {[
                                        match.course.unit,
                                        match.course.shift && titleCase(match.course.shift)
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}{' '}
                                    · {plural(match.credits.length, 'matéria', 'matérias')} ·{' '}
                                    {hours(match.hours)}
                                </span>
                            </summary>
                            <ListCard>
                                {match.credits
                                    .toSorted((a, b) => a.credit.depth - b.credit.depth)
                                    .map(({ subject, credit }) => (
                                        <div key={subject.code} className="py-2 text-sm">
                                            <span className="flex justify-between gap-2">
                                                <span className="min-w-0 wrap-anywhere">
                                                    {titleCase(subject.name)}
                                                </span>
                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                    {subject.code}
                                                    {subject.hours
                                                        ? ` · ${hours(subject.hours)}`
                                                        : ''}
                                                </span>
                                            </span>
                                            <span
                                                className={cn(
                                                    'text-xs',
                                                    credit.kind === 'inversa'
                                                        ? 'text-warning'
                                                        : 'text-muted-foreground'
                                                )}
                                            >
                                                {why(credit, names)}
                                            </span>
                                        </div>
                                    ))}
                            </ListCard>
                        </details>
                    ))}
                    {list.length > shown && (
                        <Button
                            variant="outline"
                            className="self-center"
                            onClick={() => setShown((n) => n + PAGE)}
                        >
                            Mostrar mais cursos
                        </Button>
                    )}
                    {list.length === 0 && <Note>Nenhum curso encontrado com esses filtros.</Note>}
                </>
            )}

            {view === 'materia' && (
                <>
                    <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                        {plural(subjects.length, 'matéria sua', 'matérias suas')} com equivalente ou
                        em mais de um curso
                    </p>
                    {subjects.slice(0, shown).map((row) => (
                        <details
                            key={row.subject.code}
                            className="rounded-2xl bg-card p-3 ring-1 ring-foreground/8"
                        >
                            <summary className="cursor-pointer">
                                <span className="font-medium">{titleCase(row.subject.name)}</span>
                                <span className="block text-xs text-muted-foreground">
                                    {row.subject.code} · vale em{' '}
                                    {plural(row.courses.length, 'curso', 'cursos')}
                                    {row.rendered.length > 0 &&
                                        ` · ${plural(row.rendered.length, 'equivalente', 'equivalentes')}`}
                                </span>
                            </summary>
                            {row.rendered.length > 0 && (
                                <ListCard>
                                    {row.rendered.map(({ subject, credit }) => (
                                        <div key={subject.code} className="py-2 text-sm">
                                            <span className="flex justify-between gap-2">
                                                <span className="min-w-0 wrap-anywhere">
                                                    {titleCase(subject.name)}
                                                </span>
                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                    {subject.code}
                                                </span>
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {why(credit, names)}
                                            </span>
                                        </div>
                                    ))}
                                </ListCard>
                            )}
                            <p className="mt-2 text-xs text-muted-foreground">
                                Cursos:{' '}
                                {row.courses
                                    .slice(0, 8)
                                    .map((id) => titleCase(courseName.get(id)?.name ?? ''))
                                    .filter(Boolean)
                                    .join(', ')}
                                {row.courses.length > 8 && ` e mais ${row.courses.length - 8}`}
                            </p>
                        </details>
                    ))}
                    {subjects.length > shown && (
                        <Button
                            variant="outline"
                            className="self-center"
                            onClick={() => setShown((n) => n + PAGE)}
                        >
                            Mostrar mais matérias
                        </Button>
                    )}
                    {subjects.length === 0 && <Note>Nenhuma matéria encontrada.</Note>}
                </>
            )}

            {view === 'meu' && (
                <>
                    <Note>
                        Matérias pendentes do seu fluxo que o seu histórico já cobre por
                        equivalência cadastrada. Vale confirmar com a coordenação.
                    </Note>
                    {covered.length === 0 ? (
                        <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                            Nenhuma pendente do seu fluxo tem equivalente no seu histórico.
                        </p>
                    ) : (
                        <ListCard>
                            {covered.map(({ subject, credit }) => (
                                <div key={subject.code} className="py-2.5 text-sm">
                                    <span className="flex justify-between gap-2">
                                        <span className="min-w-0 font-medium wrap-anywhere">
                                            {titleCase(subject.name)}
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {subject.code}
                                            {subject.hours ? ` · ${hours(subject.hours)}` : ''}
                                        </span>
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {why(credit, names)}
                                    </span>
                                </div>
                            ))}
                        </ListCard>
                    )}
                </>
            )}
            <Note>
                Equivalência cadastrada não é aproveitamento garantido: cada coordenação decide o
                que aproveita. Para pedir, veja os formulários no{' '}
                <Link to="/mural-unb" className="font-semibold text-primary">
                    Mural UnB
                </Link>
                .
            </Note>
        </div>
    );
}

export function EquivalenceStandalone() {
    const data = useGraduationData();
    const graph = useQuery(equivalencesQueryOptions);
    if (data.status === 'login') return <LoginPromptCard />;
    if (data.status === 'loading' || graph.isPending)
        return <LoadingText>Cruzando o seu histórico com as equivalências...</LoadingText>;
    if (data.status === 'error' || graph.isError || !graph.data)
        return (
            <ErrorCard
                message="Não foi possível carregar as equivalências."
                onRetry={() => {
                    data.retry();
                    void graph.refetch();
                }}
            />
        );
    if (data.status === 'unavailable' || !data.user || !data.planning)
        return (
            <p className="text-sm text-muted-foreground">
                O mapa precisa do curso e do semestre de ingresso do seu perfil.{' '}
                <Link to="/perfil" className="font-bold text-primary">
                    Abrir perfil
                </Link>
            </p>
        );
    return (
        <EquivalenceMapView
            data={{ ...data, user: data.user, planning: data.planning }}
            graph={graph.data}
        />
    );
}
