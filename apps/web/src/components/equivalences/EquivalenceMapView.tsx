import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Disclosure } from '#/components/Disclosure';
import { ErrorCard, StaleDataNotice } from '#/components/ErrorState';
import { type Ready, fold, hours, Note } from '#/components/graduation/Sections';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { ListCard } from '#/components/ListCard';
import { LoadingText } from '#/components/LoadingText';
import { SearchField } from '#/components/SearchField';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    type Credit,
    type EquivalenceMap,
    buildCredits,
    bySubject,
    courseCredit,
    matchCourses
} from '#/lib/equivalences';
import { plural } from '#/lib/plural';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import { equivalencesQueryOptions } from '#/queries/equivalences';

type View = 'curso' | 'materia' | 'meu';
const VIEWS: View[] = ['curso', 'materia', 'meu'];
type Sort = 'horas' | 'materias' | 'nome' | 'percentual';
const SORTS: Sort[] = ['horas', 'percentual', 'materias', 'nome'];
type SubjectSort = 'cursos' | 'equivalentes' | 'nome';
const field = 'h-10 min-w-0 rounded-lg border border-input bg-background px-2 text-sm';
const PAGE = 25;

function why(credit: Credit, names: ReadonlyMap<string, string>): string {
    const from = credit.from.map((code) => titleCase(names.get(code) ?? code)).join(' e ');
    if (credit.kind === 'igual') return 'a mesma matéria que você já fez';
    if (credit.kind === 'inversa')
        return `${from} cita esta como equivalente, mas o cadastro não volta: confira`;
    const rule = credit.depth > 1 ? `equivale, em cadeia, a ${from}` : `equivale a ${from}`;
    return credit.onlyHere ? `${rule} (só na matriz deste curso)` : rule;
}

export function EquivalenceMapView({ data, graph }: { data: Ready; graph: EquivalenceMap }) {
    const [view, setView] = useState<View>('curso');
    const [chain, setChain] = useState('3');
    const [query, setQuery] = useState('');
    const [unit, setUnit] = useState('');
    const [sort, setSort] = useState<Sort>('horas');
    const [hideOwn, setHideOwn] = useState(true);
    const [minShare, setMinShare] = useState('0');
    const [confirmedOnly, setConfirmedOnly] = useState(false);
    const [subjectSort, setSubjectSort] = useState<SubjectSort>('cursos');
    const [shown, setShown] = useState(PAGE);
    const ownCourse = data.user.course?.id ?? null;
    const completed = useMemo(() => [...data.completedCodes], [data.completedCodes]);
    const names = useMemo(
        () => new Map(graph.subjects.map((subject) => [subject.code, subject.name])),
        [graph]
    );
    const credits = useMemo(() => {
        const all = buildCredits(graph.subjects, completed, Number(chain));
        // "só as confirmadas": tira as que o cadastro cita num sentido só
        return confirmedOnly
            ? new Map([...all].filter(([, credit]) => credit.kind !== 'inversa'))
            : all;
    }, [graph, completed, chain, confirmedOnly]);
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
                .filter((match) => match.share >= Number(minShare))
                .filter((match) => !text || fold(match.course.name).includes(text))
                .toSorted((a, b) =>
                    sort === 'percentual'
                        ? b.share - a.share || b.hours - a.hours
                        : sort === 'materias'
                          ? b.credits.length - a.credits.length || b.hours - a.hours
                          : sort === 'nome'
                            ? a.course.name.localeCompare(b.course.name)
                            : b.hours - a.hours
                ),
        [matches, hideOwn, ownCourse, unit, text, sort, minShare]
    );
    const equivalent = useMemo(
        () => [...credits.values()].filter((credit) => credit.kind !== 'igual').length,
        [credits]
    );
    const subjectRows = useMemo(
        () => bySubject(graph, credits, completed),
        [graph, credits, completed]
    );
    const subjects = useMemo(() => {
        const rows = subjectRows
            .filter((row) => row.rendered.length > 0 || row.courses.length > 1)
            .filter(
                (row) => !text || fold(`${row.subject.name} ${row.subject.code}`).includes(text)
            )
            .toSorted((a, b) =>
                subjectSort === 'nome'
                    ? a.subject.name.localeCompare(b.subject.name)
                    : subjectSort === 'equivalentes'
                      ? b.rendered.length - a.rendered.length || b.courses.length - a.courses.length
                      : b.courses.length - a.courses.length ||
                        a.subject.name.localeCompare(b.subject.name)
            );
        return rows;
    }, [subjectRows, text, subjectSort]);
    const withEquivalent = useMemo(
        () => subjectRows.filter((row) => row.rendered.length > 0).length,
        [subjectRows]
    );
    const chained = useMemo(
        () => [...credits.values()].filter((credit) => credit.depth >= 2).length,
        [credits]
    );
    // o próprio curso sempre aproveita o histórico: aqui só contam os outros
    const others = matches.filter((match) => match.course.id !== ownCourse);
    const best = others[0] ?? null;
    const byCode = useMemo(
        () => new Map(graph.subjects.map((subject) => [subject.code, subject])),
        [graph]
    );
    const covered = useMemo(() => {
        const { model, state } = data.planning;
        return model.subjects
            .filter((subject) => state(subject) !== 'completed')
            .flatMap((subject) => {
                const entry = byCode.get(subject.code);
                const credit =
                    credits.get(subject.code) ??
                    (entry && ownCourse != null
                        ? courseCredit(entry, ownCourse, credits)
                        : undefined);
                return credit && credit.kind !== 'igual' ? [{ subject, credit }] : [];
            });
    }, [data.planning, credits, byCode, ownCourse]);
    const savedHours = covered.reduce((sum, { subject }) => sum + (subject.hours ?? 0), 0);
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
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
                {[
                    {
                        label: 'Matérias no histórico',
                        value: String(completed.length),
                        hint: 'concluídas e consideradas no cruzamento'
                    },
                    {
                        label: 'Suas com equivalente',
                        value: String(withEquivalent),
                        hint: `de ${completed.length}, quantas têm outra matéria equivalente`
                    },
                    {
                        label: 'Outras que valem',
                        value: String(equivalent),
                        hint: 'matérias diferentes que o seu histórico também cobre'
                    },
                    {
                        label: 'Cursos que aproveitam',
                        value: String(others.length),
                        hint: 'com ao menos uma matéria coberta'
                    },
                    {
                        label: 'Melhor outro curso',
                        value: best ? `${Math.round(best.share * 100)}%` : '—',
                        hint: best
                            ? `${titleCase(best.course.name)}, das ${hours(best.total.hours)} obrigatórias`
                            : 'nenhum curso encontrado'
                    },
                    {
                        label: 'Pendentes do seu fluxo',
                        value: String(covered.length),
                        hint:
                            covered.length > 0
                                ? `já cobertas por equivalência (${hours(savedHours)})`
                                : 'nenhuma coberta por equivalência'
                    }
                ].map((item) => (
                    <Card key={item.label} size="sm" className="gap-0 p-2">
                        <span className="text-xs text-muted-foreground">{item.label}</span>
                        <span className="text-xl font-semibold text-primary tabular-nums">
                            {item.value}
                        </span>
                        <span className="text-[11px] leading-tight text-muted-foreground">
                            {item.hint}
                        </span>
                    </Card>
                ))}
            </div>
            <Disclosure summary="Como ler estes números">
                <div className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
                    <p>
                        Uma <strong>equivalência</strong> diz que cursar a matéria A vale como
                        cursar a matéria B. Exemplo: você fez 40 matérias; destas, 25 têm ao menos
                        uma equivalente cadastrada (&quot;Suas com equivalente&quot;), e juntas
                        rendem 70 matérias diferentes que o seu histórico também cobre (&quot;Outras
                        que valem&quot;). Por isso o segundo número pode passar do primeiro.
                    </p>
                    <p>
                        O percentual de cada curso é a parte das horas obrigatórias da matriz atual
                        dele que o seu histórico cobre. Em cadeia, a equivalência de uma
                        equivalência também conta; as marcadas como &quot;a confirmar&quot; só
                        aparecem num sentido do cadastro.
                    </p>
                    {chained > 0 && (
                        <p>
                            {plural(chained, 'matéria vale', 'matérias valem')} só por cadeia (duas
                            ou mais equivalências seguidas).
                        </p>
                    )}
                </div>
            </Disclosure>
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
                    onChange={(event) => {
                        setChain(event.currentTarget.value);
                        setShown(PAGE);
                    }}
                >
                    <option value="1">Só as diretas (A vale por B)</option>
                    <option value="2">Diretas e uma em cadeia</option>
                    <option value="3">Todas, inclusive equivalência de equivalência</option>
                </select>
            </label>
            <label className="flex items-center gap-2 px-1 text-sm">
                <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={confirmedOnly}
                    onChange={(event) => {
                        setConfirmedOnly(event.currentTarget.checked);
                        setShown(PAGE);
                    }}
                />
                Só as que o cadastro confirma nos dois sentidos
            </label>

            {view !== 'meu' && (
                <SearchField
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
                                onChange={(event) => {
                                    setUnit(event.currentTarget.value);
                                    setShown(PAGE);
                                }}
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
                                onChange={(event) => {
                                    setSort(
                                        SORTS.find((item) => item === event.currentTarget.value) ??
                                            'horas'
                                    );
                                    setShown(PAGE);
                                }}
                            >
                                <option value="horas">Mais horas aproveitadas</option>
                                <option value="percentual">Maior parte das obrigatórias</option>
                                <option value="materias">Mais matérias</option>
                                <option value="nome">Nome do curso</option>
                            </select>
                        </label>
                        <label className="col-span-2 flex flex-col gap-1">
                            <span className="text-xs text-muted-foreground">
                                Mínimo das obrigatórias aproveitado
                            </span>
                            <select
                                className={field}
                                value={minShare}
                                onChange={(event) => {
                                    setMinShare(event.currentTarget.value);
                                    setShown(PAGE);
                                }}
                            >
                                <option value="0">Qualquer</option>
                                <option value="0.1">Pelo menos 10%</option>
                                <option value="0.25">Pelo menos 25%</option>
                                <option value="0.5">Pelo menos 50%</option>
                            </select>
                        </label>
                        <label className="col-span-2 flex items-center gap-2">
                            <input
                                type="checkbox"
                                className="size-4 accent-primary"
                                checked={hideOwn}
                                onChange={(event) => {
                                    setHideOwn(event.currentTarget.checked);
                                    setShown(PAGE);
                                }}
                            />
                            Esconder o meu curso
                        </label>
                    </div>
                    <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                        {plural(list.length, 'curso', 'cursos')}
                    </p>
                    {list.slice(0, shown).map((match) => (
                        <Disclosure
                            key={match.course.id}
                            summaryClassName="font-normal"
                            summary={
                                <>
                                    <span className="font-medium">
                                        {titleCase(match.course.name)}
                                    </span>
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
                                    <span
                                        className="mt-1.5 flex items-center gap-2 text-xs tabular-nums"
                                        aria-label={`${Math.round(match.share * 100)}% das obrigatórias`}
                                    >
                                        <span
                                            className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                                            aria-hidden="true"
                                        >
                                            <span
                                                className="block h-full rounded-full bg-primary"
                                                style={{
                                                    width: `${Math.round(match.share * 100)}%`
                                                }}
                                            />
                                        </span>
                                        {Math.round(match.share * 100)}% de{' '}
                                        {hours(match.total.hours)} obrigatórias
                                    </span>
                                </>
                            }
                        >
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
                        </Disclosure>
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
                    <label className="flex flex-col gap-1 px-1 text-sm">
                        <span className="text-xs text-muted-foreground">Ordenar por</span>
                        <select
                            className={field}
                            value={subjectSort}
                            onChange={(event) => {
                                const next = event.currentTarget.value;
                                if (next === 'cursos' || next === 'equivalentes' || next === 'nome')
                                    setSubjectSort(next);
                            }}
                        >
                            <option value="cursos">Vale em mais cursos</option>
                            <option value="equivalentes">Mais equivalentes</option>
                            <option value="nome">Nome da matéria</option>
                        </select>
                    </label>
                    <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                        {plural(subjects.length, 'matéria sua', 'matérias suas')} com equivalente ou
                        em mais de um curso
                    </p>
                    {subjects.slice(0, shown).map((row) => (
                        <Disclosure
                            key={row.subject.code}
                            summaryClassName="font-normal"
                            summary={
                                <>
                                    <span className="font-medium">
                                        {titleCase(row.subject.name)}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {row.subject.code} · vale em{' '}
                                        {plural(row.courses.length, 'curso', 'cursos')}
                                        {row.rendered.length > 0 &&
                                            ` · ${plural(row.rendered.length, 'equivalente', 'equivalentes')}`}
                                    </span>
                                </>
                            }
                        >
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
                        </Disclosure>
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

            {data.matrix && (
                <p className="mt-1 px-1 text-xs text-muted-foreground">
                    Fluxo comparado: Matriz {data.matrix.code} ({data.matrix.valid_from})
                </p>
            )}
            {view === 'meu' && (
                <>
                    <Note>
                        Matérias pendentes do seu fluxo que o seu histórico já cobre por
                        equivalência cadastrada. Vale confirmar com a coordenação.
                    </Note>
                    {covered.length > 0 && (
                        <p className="rounded-xl bg-primary/10 p-3 text-sm">
                            {plural(covered.length, 'matéria pendente', 'matérias pendentes')} do
                            seu fluxo já {covered.length === 1 ? 'está coberta' : 'estão cobertas'}{' '}
                            por equivalência, somando <strong>{hours(savedHours)}</strong> que você
                            não precisaria cursar.
                        </p>
                    )}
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
    if (data.status === 'error' || !graph.data)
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
        <>
            {graph.isError && <StaleDataNotice subject="as equivalências" className="mb-3" />}
            <EquivalenceMapView
                data={{ ...data, user: data.user, planning: data.planning }}
                graph={graph.data}
            />
        </>
    );
}
