import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { cn } from 'cn';
import {
    AlertCircle,
    ArrowLeftRight,
    BarChart3,
    ChevronDown,
    ChevronRight,
    Download,
    Equal,
    Scale,
    TrendingDown,
    TrendingUp
} from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1, parseAsInteger } from 'nuqs/server';
import { useMemo, useState, type ReactNode } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';

import { estimateRegularSemester, getCurrentSemester } from '#/calendar';
import { CourseSelector } from '#/components/courses/CourseSelector';
import { CourseIndicatorsDrawer } from '#/components/curriculum/CourseIndicatorsDrawer';
import { ErrorCard, ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { HelpHint } from '#/components/HelpHint';
import { LoadingText } from '#/components/LoadingText';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '#/components/ui/chart';
import {
    buildComparisonSeries,
    evaluateMetricDiff,
    findCommonDpoYear,
    findCommonPasCycle,
    findCommonVestibularEdition,
    summarizeCurriculum,
    type DiffOutcome,
    type DiffTone
} from '#/lib/course-compare';
import { courseCampusAndUnit, courseCampusLabel } from '#/lib/course-search';
import { resolveEffectiveDpoPreliminary, useDpoPreliminaryMode } from '#/lib/dpo-preliminary';
import { COMPARATOR_HELP_TOPICS, type HelpTopic } from '#/lib/help-topics';
import { downloadOpenData } from '#/lib/open-data';
import { useAppConfig } from '#/queries/app-config';
import { allCoursesCatalogQueryOptions, type PublicCourse } from '#/queries/courses';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { ApiError } from '#/queries/errors';
import {
    courseIndicatorsQueryOptions,
    coursesIndicatorsSummaryWithPreliminaryOptions,
    formatIndicatorNumber,
    formatIndicatorPercent,
    formatPasScore,
    type CourseIndicatorsDetail
} from '#/queries/indicators';

const compareSearchParsers = {
    cursoA: parseAsInteger,
    cursoB: parseAsInteger
};

type MatrixQuery = { isLoading: boolean; isLoadingError: boolean; error: unknown };

/** O 404 é resposta legítima: curso sem currículo cadastrado. O resto é falha, e dá para repetir. */
const matrixFailed = ({ isLoadingError, error }: MatrixQuery) =>
    isLoadingError && !(error instanceof ApiError && error.isNotFound);

function missingMatrix(query: MatrixQuery) {
    if (query.isLoading) return 'Carregando...';
    return matrixFailed(query) ? '—' : 'Sem matriz ativa';
}

export const Route = createFileRoute('/_app/comparar-cursos')({
    validateSearch: createStandardSchemaV1(compareSearchParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Comparar cursos e turnos | Followw' }] }),
    staticData: {
        wide: true,
        header: () => <BackHeader to="/mais" title="Comparar cursos e turnos" />
    },
    errorComponent: ErrorState,
    component: CompareCoursesPage
});

const QUOTA_CHOICES: ReadonlyArray<readonly [string, string]> = [
    ['universal', 'Sistema Universal'],
    ['negros', 'Cotas para Negros'],
    ['ep_baixa_ppi', 'EP · Renda ≤ SM · PPIQ'],
    ['ep_baixa_nao_ppi', 'EP · Renda ≤ SM · Não PPIQ'],
    ['ep_alta_ppi', 'EP · Renda > SM · PPIQ'],
    ['ep_alta_nao_ppi', 'EP · Renda > SM · Não PPIQ']
];

type SectionId =
    | 'visao_geral'
    | 'ingresso'
    | 'curriculo'
    | 'desempenho'
    | 'permanencia'
    | 'historico';

const SERIES_CHART_CONFIG = {
    valorA: { label: 'Curso A', color: 'var(--info)' },
    valorB: { label: 'Curso B', color: 'var(--warning)' }
};

function toneBadgeClass(tone: DiffTone): string {
    if (tone === 'favorable') {
        return 'text-success';
    }
    if (tone === 'unfavorable') {
        return 'text-destructive';
    }
    if (tone === 'incompatible') {
        return 'text-warning';
    }
    return 'text-foreground';
}

function ToneIcon({ tone }: { tone: DiffTone }) {
    if (tone === 'favorable') return <TrendingUp className="size-3 shrink-0" aria-hidden="true" />;
    if (tone === 'unfavorable')
        return <TrendingDown className="size-3 shrink-0" aria-hidden="true" />;
    if (tone === 'incompatible')
        return <AlertCircle className="size-3 shrink-0" aria-hidden="true" />;
    return <Equal className="size-3 shrink-0 opacity-60" aria-hidden="true" />;
}

function CompareRow({
    label,
    hint,
    helpTopic,
    valueA,
    valueB,
    subA,
    subB,
    diff
}: {
    label: string;
    hint?: string;
    helpTopic: HelpTopic;
    valueA: string;
    valueB: string;
    subA?: string | null;
    subB?: string | null;
    diff?: DiffOutcome;
}) {
    const toneA = diff?.toneA ?? 'neutral';
    const toneB = diff?.toneB ?? 'neutral';

    return (
        <div className="grid grid-cols-2 gap-2 border-b border-border/60 py-3 last:border-b-0 sm:grid-cols-[1.35fr_1fr_1fr] sm:items-center sm:gap-3 desk:grid-cols-[1.2fr_1fr_1fr]">
            <div className="col-span-2 min-w-0 space-y-0.5 sm:col-span-1">
                <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium break-words text-foreground">{label}</span>
                    <HelpHint topic={helpTopic} compact />
                </div>
                {hint && <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>}
                {diff?.reason && (
                    <p className="text-[11px] font-medium text-warning">{diff.reason}</p>
                )}
            </div>

            <div className="flex min-w-0 flex-col items-start gap-1 sm:items-end desk:items-start">
                <span className="text-[11px] font-medium text-muted-foreground sm:hidden">
                    Curso A
                </span>
                <div className="flex min-w-0 flex-col items-start sm:items-end desk:items-start">
                    <span
                        className={cn(
                            'inline-flex min-w-0 items-start gap-1 text-sm font-semibold wrap-anywhere tabular-nums',
                            toneBadgeClass(toneA)
                        )}
                    >
                        {toneA !== 'neutral' && <ToneIcon tone={toneA} />}
                        {valueA}
                    </span>
                    {subA && (
                        <span className="mt-0.5 text-[10px] text-muted-foreground">{subA}</span>
                    )}
                </div>
            </div>

            <div className="flex min-w-0 flex-col items-start gap-1 sm:items-end desk:items-start">
                <span className="text-[11px] font-medium text-muted-foreground sm:hidden">
                    Curso B
                </span>
                <div className="flex min-w-0 flex-col items-start sm:items-end desk:items-start">
                    <span
                        className={cn(
                            'inline-flex min-w-0 items-start gap-1 text-sm font-semibold wrap-anywhere tabular-nums',
                            toneBadgeClass(toneB)
                        )}
                    >
                        {toneB !== 'neutral' && <ToneIcon tone={toneB} />}
                        {valueB}
                    </span>
                    {subB && (
                        <span className="mt-0.5 text-[10px] text-muted-foreground">{subB}</span>
                    )}
                </div>
            </div>
        </div>
    );
}

function CollapsibleSection({
    id,
    title,
    subtitle,
    openSections,
    onToggle,
    children
}: {
    id: SectionId;
    title: string;
    subtitle: string;
    openSections: Record<SectionId, boolean>;
    onToggle: (id: SectionId) => void;
    children: ReactNode;
}) {
    const isOpen = openSections[id];
    return (
        <Card className="overflow-hidden p-0">
            <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => onToggle(id)}
                className="flex w-full items-center justify-between gap-3 bg-muted/25 px-4 py-3 text-left transition-colors hover:bg-muted/45"
            >
                <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground">{title}</h2>
                    <p className="text-[11px] text-muted-foreground">{subtitle}</p>
                </div>
                {isOpen ? (
                    <ChevronDown
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                    />
                ) : (
                    <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                    />
                )}
            </button>
            {isOpen && <div className="px-4 py-2">{children}</div>}
        </Card>
    );
}

function formatCourseFullName(
    c: PublicCourse | null,
    det: CourseIndicatorsDetail | undefined
): string {
    if (!c) return det?.pas_history?.[0]?.nome ?? 'Curso não selecionado';
    return `${c.name} · ${c.degree}${c.shift ? ` · ${c.shift}` : ''} · ${courseCampusLabel(c)}`;
}

function CompareCoursesPage() {
    const hydrated = useHydrated();
    return hydrated ? <CompareCoursesContent /> : <LoadingText>Carregando comparador…</LoadingText>;
}

function CompareCoursesContent() {
    const { config, courseCompare } = useAppConfig();
    const dpoMode = useDpoPreliminaryMode();
    const preliminary = resolveEffectiveDpoPreliminary(dpoMode, config);
    const [{ cursoA, cursoB }, setSearch] = useQueryStates(compareSearchParsers, {
        history: 'replace',
        scroll: false
    });

    const [explore, setExplore] = useState(false);
    const [quotaId, setQuotaId] = useState('universal');
    const [chartMetric, setChartMetric] = useState<'pas' | 'evasao' | 'aprovacao' | 'matriculados'>(
        'pas'
    );
    const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
        visao_geral: true,
        ingresso: true,
        curriculo: false,
        desempenho: false,
        permanencia: false,
        historico: false
    });

    const currentSem = getCurrentSemester()?.semester ?? estimateRegularSemester();

    const catalogQuery = useQuery(allCoursesCatalogQueryOptions);
    const indicatorsSummaryQuery = useQuery(
        coursesIndicatorsSummaryWithPreliminaryOptions(preliminary)
    );
    const detailA = useQuery({
        ...courseIndicatorsQueryOptions(cursoA ?? 0, undefined, undefined, preliminary),
        enabled: Boolean(cursoA && cursoA > 0)
    });
    const detailB = useQuery({
        ...courseIndicatorsQueryOptions(cursoB ?? 0, undefined, undefined, preliminary),
        enabled: Boolean(cursoB && cursoB > 0)
    });
    const curriculumA = useQuery({
        ...curriculumQueryOptions(cursoA ?? 0, currentSem, undefined, null, true),
        enabled: Boolean(cursoA && cursoA > 0),
        retry: false
    });
    const curriculumB = useQuery({
        ...curriculumQueryOptions(cursoB ?? 0, currentSem, undefined, null, true),
        enabled: Boolean(cursoB && cursoB > 0),
        retry: false
    });

    const failedCurricula = [curriculumA, curriculumB].filter(matrixFailed);

    const courses = useMemo(() => catalogQuery.data ?? [], [catalogQuery.data]);
    const indicatorsMap = indicatorsSummaryQuery.data?.courses ?? {};

    const courseA = useMemo(() => courses.find((c) => c.id === cursoA) ?? null, [courses, cursoA]);
    const courseB = useMemo(() => courses.find((c) => c.id === cursoB) ?? null, [courses, cursoB]);

    const [useLatestDpo, setUseLatestDpo] = useState(false);
    const historyA = detailA.data?.historical_metrics;
    const historyB = detailB.data?.historical_metrics;
    const latestA = historyA?.[0];
    const latestB = historyB?.[0];
    const commonDpo = findCommonDpoYear(historyA, historyB);
    const dpoComparison = useLatestDpo
        ? findCommonDpoYear(historyA?.slice(0, 1), historyB?.slice(0, 1))
        : commonDpo;
    const hasDifferentDpoYears =
        latestA && latestB && commonDpo.year !== null && latestA.ano !== latestB.ano;
    const commonPas = useMemo(
        () => findCommonPasCycle(detailA.data?.pas_history, detailB.data?.pas_history, quotaId),
        [detailA.data, detailB.data, quotaId]
    );
    const commonVest = useMemo(
        () =>
            findCommonVestibularEdition(
                detailA.data?.vestibular_history,
                detailB.data?.vestibular_history,
                quotaId
            ),
        [detailA.data, detailB.data, quotaId]
    );
    const currSumA = useMemo(() => summarizeCurriculum(curriculumA.data), [curriculumA.data]);
    const currSumB = useMemo(() => summarizeCurriculum(curriculumB.data), [curriculumB.data]);
    const seriesData = useMemo(
        () => buildComparisonSeries(detailA.data, detailB.data, chartMetric),
        [detailA.data, detailB.data, chartMetric]
    );

    if (!courseCompare) {
        return (
            <p className="text-sm text-muted-foreground">
                A comparação de cursos está desativada pela administração no momento.
            </p>
        );
    }

    const toggleSection = (id: SectionId) =>
        setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));

    const hasBoth = !explore && Boolean(cursoA && cursoB);
    const isLoadingDetails = hasBoth && (detailA.isLoading || detailB.isLoading);
    const metA = dpoComparison.metricsA;
    const metB = dpoComparison.metricsB;
    const formadosA = metA?.taxa_sucesso ?? metA?.taxa_sucesso_area ?? null;
    const formadosB = metB?.taxa_sucesso ?? metB?.taxa_sucesso_area ?? null;
    const compareVal = evaluateMetricDiff;

    const exportPayload = () => [
        {
            secao: 'Visão geral',
            indicador: 'Curso completo',
            curso_a: formatCourseFullName(courseA, detailA.data),
            curso_b: formatCourseFullName(courseB, detailB.data),
            periodo: 'Catálogo Followw',
            fonte: 'SIGAA UnB'
        },
        {
            secao: 'Ingresso e concorrência',
            indicador: `Nota de corte PAS (${quotaId})`,
            curso_a: commonPas.scoreA,
            curso_b: commonPas.scoreB,
            periodo: commonPas.cycle ?? '—',
            fonte: 'Cebraspe'
        },
        {
            secao: 'Ingresso e concorrência',
            indicador: 'Demanda candidato/vaga (PAS)',
            curso_a: commonPas.entryA?.demanda_total ?? null,
            curso_b: commonPas.entryB?.demanda_total ?? null,
            periodo: commonPas.cycle ?? '—',
            fonte: 'Cebraspe'
        },
        {
            secao: 'Ingresso e concorrência',
            indicador: `Nota de corte Vestibular (${quotaId})`,
            curso_a: commonVest.scoreA,
            curso_b: commonVest.scoreB,
            periodo: commonVest.edition ?? '—',
            fonte: 'Cebraspe'
        },
        {
            secao: 'Estrutura curricular',
            indicador: 'Carga horária total (h)',
            curso_a: currSumA?.totalWorkload ?? null,
            curso_b: currSumB?.totalWorkload ?? null,
            periodo: `${currSumA?.validFrom ?? '—'} vs ${currSumB?.validFrom ?? '—'}`,
            fonte: 'SIGAA Currículos'
        },
        {
            secao: 'Desempenho acadêmico',
            indicador: 'Aprovação em disciplinas (%)',
            curso_a: metA?.disciplinas?.taxa_aprovacao ?? null,
            curso_b: metB?.disciplinas?.taxa_aprovacao ?? null,
            periodo: dpoComparison.year
                ? String(dpoComparison.year)
                : `${metA?.ano ?? '—'} / ${metB?.ano ?? '—'}`,
            fonte: 'DPO Anuário'
        },
        {
            secao: 'Permanência e conclusão',
            indicador: 'Evasão anual (%)',
            curso_a: metA?.taxa_evasao ?? null,
            curso_b: metB?.taxa_evasao ?? null,
            periodo: dpoComparison.year
                ? String(dpoComparison.year)
                : `${metA?.ano ?? '—'} / ${metB?.ano ?? '—'}`,
            fonte: 'DPO Anuário'
        },
        {
            secao: 'Permanência e conclusão',
            indicador: 'Formados por 100 ingressantes (razão transversal)',
            curso_a: formadosA,
            curso_b: formadosB,
            periodo: dpoComparison.year
                ? String(dpoComparison.year)
                : `${metA?.ano ?? '—'} / ${metB?.ano ?? '—'}`,
            fonte: 'DPO Anuário'
        }
    ];

    return (
        <div className="flex flex-col gap-4 pb-24">
            <Card className="flex flex-col gap-2 bg-primary/[0.04] p-3.5 text-xs ring-primary/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                    <Scale className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <p className="text-muted-foreground">
                        Consulte o catálogo completo da UnB ({courses.length} cursos).
                    </p>
                </div>
                {hasBoth && (
                    <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void setSearch({ cursoA: cursoB, cursoB: cursoA })}
                        className="shrink-0 self-start sm:self-center"
                    >
                        <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                        Inverter A ↔ B
                    </Button>
                )}
            </Card>

            <div className="flex flex-wrap gap-2" aria-label="Modo de consulta">
                <Button
                    type="button"
                    aria-pressed={!explore}
                    variant={explore ? 'outline' : 'default'}
                    onClick={() => setExplore(false)}
                >
                    Comparar dois cursos
                </Button>
                <Button
                    type="button"
                    aria-pressed={explore}
                    variant={explore ? 'default' : 'outline'}
                    onClick={() => setExplore(true)}
                >
                    Explorar um curso
                </Button>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Card className="p-3.5">
                    <CourseSelector
                        label={explore ? 'Curso' : 'Curso A'}
                        courses={courses}
                        value={courseA}
                        loading={catalogQuery.isLoading}
                        indicatorsMap={indicatorsMap}
                        disabledIds={!explore && cursoB ? [cursoB] : []}
                        onChange={(c) => void setSearch({ cursoA: c?.id ?? null })}
                    />
                </Card>
                {!explore && (
                    <Card className="p-3.5">
                        <CourseSelector
                            label="Curso B"
                            courses={courses}
                            value={courseB}
                            loading={catalogQuery.isLoading}
                            indicatorsMap={indicatorsMap}
                            disabledIds={cursoA ? [cursoA] : []}
                            onChange={(c) => void setSearch({ cursoB: c?.id ?? null })}
                        />
                    </Card>
                )}
            </div>

            {catalogQuery.isLoadingError && (
                <ErrorCard
                    message="Não foi possível carregar o catálogo completo de cursos."
                    onRetry={() => catalogQuery.refetch()}
                />
            )}

            {explore && (
                <section className="flex flex-col gap-3">
                    {courseA && (
                        <CourseIndicatorsDrawer
                            courseId={courseA.id}
                            courseName={courseA.name}
                            degree={courseA.degree}
                        />
                    )}
                    <Link
                        to="/estatisticas"
                        className="text-sm font-medium text-primary hover:underline"
                    >
                        Radar por campus e ranking de retenção
                    </Link>
                    <Link
                        to="/buscar"
                        search={{ category: 'courses' }}
                        className="text-sm font-medium text-primary hover:underline"
                    >
                        Consultar catálogo e matrizes
                    </Link>
                </section>
            )}

            {hasBoth && (
                <>
                    <div
                        className="sticky top-0 z-10 grid grid-cols-2 gap-2 rounded-xl bg-background/95 p-2 text-xs shadow-card backdrop-blur"
                        aria-label="Cursos em comparação"
                    >
                        {[courseA, courseB].map((course, index) => (
                            <span
                                key={index === 0 ? 'A' : 'B'}
                                className="min-w-0 font-semibold wrap-anywhere"
                            >
                                {index === 0 ? 'A' : 'B'} · {course?.name}{' '}
                                {course?.shift && '· ' + course.shift}
                            </span>
                        ))}
                    </div>
                    {/* Controles globais da comparação + Legenda visual */}
                    <Card className="flex flex-col gap-3 p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <label className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-muted-foreground">
                                        Cota (PAS/Vest):
                                    </span>
                                    <select
                                        aria-label="Modalidade de comparação"
                                        value={quotaId}
                                        onChange={(e) => setQuotaId(e.target.value)}
                                        className="h-10 max-w-full min-w-0 rounded-lg border border-border bg-background px-2 text-sm"
                                    >
                                        {QUOTA_CHOICES.map(([qid, qlabel]) => (
                                            <option key={qid} value={qid}>
                                                {qlabel}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <HelpHint
                                    topic={COMPARATOR_HELP_TOPICS.modalidade_ingresso}
                                    compact
                                />
                                <Badge variant="outline">
                                    {preliminary
                                        ? 'DPO: inclui dados preliminares'
                                        : 'DPO: apenas anos fechados'}
                                </Badge>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() =>
                                        downloadOpenData(
                                            'comparacao-cursos',
                                            exportPayload(),
                                            'csv'
                                        )
                                    }
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    CSV
                                </Button>
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() =>
                                        downloadOpenData(
                                            'comparacao-cursos',
                                            exportPayload(),
                                            'json'
                                        )
                                    }
                                >
                                    JSON
                                </Button>
                            </div>
                        </div>

                        {hasDifferentDpoYears && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
                                <p className="text-muted-foreground">
                                    Ano em comum {commonDpo.year}. Dados mais recentes disponíveis:
                                    A {latestA.ano} · B {latestB.ano}.
                                </p>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={useLatestDpo}
                                    onClick={() => setUseLatestDpo((active) => !active)}
                                >
                                    {useLatestDpo
                                        ? 'Usar ano em comum'
                                        : 'Ver ano mais recente de cada curso'}
                                </Button>
                            </div>
                        )}
                        {/* Legenda explícita de cores e ícones */}
                        <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-2 text-[11px]">
                            <span className="font-medium text-muted-foreground">Legenda:</span>
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium',
                                    toneBadgeClass('favorable')
                                )}
                            >
                                <TrendingUp className="size-3" aria-hidden="true" /> Mais favorável
                                (menor corte/evasão ou maior aprovação)
                            </span>
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium',
                                    toneBadgeClass('unfavorable')
                                )}
                            >
                                <TrendingDown className="size-3" aria-hidden="true" /> Menos
                                favorável
                            </span>
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium',
                                    toneBadgeClass('neutral')
                                )}
                            >
                                <Equal className="size-3" aria-hidden="true" /> Descritivo / empate
                            </span>
                            <span
                                className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium',
                                    toneBadgeClass('incompatible')
                                )}
                            >
                                <AlertCircle className="size-3" aria-hidden="true" /> Bases
                                distintas (não comparado)
                            </span>
                        </div>
                    </Card>

                    {isLoadingDetails ? (
                        <LoadingText>
                            Carregando séries DPO, matrizes e editais Cebraspe…
                        </LoadingText>
                    ) : detailA.isLoadingError || detailB.isLoadingError ? (
                        <ErrorCard
                            message="Não foi possível carregar os indicadores dos cursos."
                            onRetry={() => {
                                for (const detail of [detailA, detailB])
                                    if (detail.isLoadingError) void detail.refetch();
                            }}
                        />
                    ) : (
                        <div className="flex flex-col gap-3">
                            {/* Cabeçalho fixo das colunas no desktop */}
                            <div className="hidden grid-cols-[1.35fr_1fr_1fr] gap-3 px-4 text-xs font-semibold text-foreground sm:grid desk:grid-cols-[1.2fr_1fr_1fr]">
                                <span>Indicador</span>
                                <span className="text-right text-info desk:text-left">
                                    A · {courseA?.name ?? 'Curso A'}
                                </span>
                                <span className="text-right text-warning desk:text-left">
                                    B · {courseB?.name ?? 'Curso B'}
                                </span>
                            </div>

                            {/* 1. VISÃO GERAL */}
                            <CollapsibleSection
                                id="visao_geral"
                                title="1. Visão geral"
                                subtitle="Identificação oficial no catálogo SIGAA, turno, grau e unidade"
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                <CompareRow
                                    label="Nome completo no SIGAA"
                                    helpTopic={COMPARATOR_HELP_TOPICS.nome_sigaa}
                                    valueA={courseA?.name ?? '—'}
                                    valueB={courseB?.name ?? '—'}
                                />
                                <CompareRow
                                    label="Grau e turno"
                                    helpTopic={COMPARATOR_HELP_TOPICS.grau_turno}
                                    valueA={`${courseA?.degree ?? '—'} · ${courseA?.shift ?? 'N/D'}`}
                                    valueB={`${courseB?.degree ?? '—'} · ${courseB?.shift ?? 'N/D'}`}
                                />
                                <CompareRow
                                    label="Campus / Unidade acadêmica"
                                    helpTopic={COMPARATOR_HELP_TOPICS.campus_unidade}
                                    valueA={courseA ? courseCampusAndUnit(courseA) : '—'}
                                    valueB={courseB ? courseCampusAndUnit(courseB) : '—'}
                                />
                                <CompareRow
                                    label="Ingresso conjunto / ABI"
                                    helpTopic={COMPARATOR_HELP_TOPICS.ingresso_conjunto_abi}
                                    valueA={
                                        metA?.area ||
                                        detailA.data?.pas_history?.[0]?.ingresso_conjunto
                                            ? `Sim (${metA?.area ?? 'ABI'})`
                                            : 'Ingresso direto'
                                    }
                                    valueB={
                                        metB?.area ||
                                        detailB.data?.pas_history?.[0]?.ingresso_conjunto
                                            ? `Sim (${metB?.area ?? 'ABI'})`
                                            : 'Ingresso direto'
                                    }
                                />
                            </CollapsibleSection>

                            {/* 2. INGRESSO E CONCORRÊNCIA */}
                            <CollapsibleSection
                                id="ingresso"
                                title="2. Ingresso e concorrência (Cebraspe)"
                                subtitle="Notas de corte, demanda candidato/vaga e vagas ofertadas no ciclo em comum"
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                <CompareRow
                                    label={`Nota de corte PAS (${QUOTA_CHOICES.find(([id]) => id === quotaId)?.[1] ?? quotaId})`}
                                    hint={
                                        commonPas.cycle
                                            ? `Subprograma comparado: ${commonPas.cycle}`
                                            : undefined
                                    }
                                    helpTopic={COMPARATOR_HELP_TOPICS.nota_corte}
                                    valueA={
                                        commonPas.scoreA !== null
                                            ? formatPasScore(commonPas.scoreA)
                                            : detailA.data?.vagas_zeradas_pas?.length
                                              ? '0 selecionados'
                                              : 'Não disponível'
                                    }
                                    valueB={
                                        commonPas.scoreB !== null
                                            ? formatPasScore(commonPas.scoreB)
                                            : detailB.data?.vagas_zeradas_pas?.length
                                              ? '0 selecionados'
                                              : 'Não disponível'
                                    }
                                    subA={commonPas.entryA?.ciclo}
                                    subB={commonPas.entryB?.ciclo}
                                    diff={compareVal(
                                        commonPas.scoreA,
                                        commonPas.scoreB,
                                        'lower_is_better',
                                        {
                                            compatible: commonPas.compatible,
                                            incompatibleReason: commonPas.reason,
                                            decimals: 3
                                        }
                                    )}
                                />
                                <CompareRow
                                    label="Demanda candidato/vaga (PAS)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.demanda_vagas}
                                    valueA={
                                        commonPas.entryA?.demanda_total != null
                                            ? `${commonPas.entryA.demanda_total.toFixed(2)} c/v`
                                            : '—'
                                    }
                                    valueB={
                                        commonPas.entryB?.demanda_total != null
                                            ? `${commonPas.entryB.demanda_total.toFixed(2)} c/v`
                                            : '—'
                                    }
                                    subA={
                                        commonPas.entryA?.inscritos_total != null
                                            ? `${formatIndicatorNumber(commonPas.entryA.inscritos_total)} inscritos`
                                            : null
                                    }
                                    subB={
                                        commonPas.entryB?.inscritos_total != null
                                            ? `${formatIndicatorNumber(commonPas.entryB.inscritos_total)} inscritos`
                                            : null
                                    }
                                    diff={compareVal(
                                        commonPas.entryA?.demanda_total,
                                        commonPas.entryB?.demanda_total,
                                        'lower_is_better',
                                        { compatible: commonPas.compatible, decimals: 2 }
                                    )}
                                />
                                <CompareRow
                                    label="Vagas ofertadas / Não preenchidas (PAS)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.vagas_pas}
                                    valueA={
                                        commonPas.entryA?.vagas_ofertadas != null
                                            ? `${commonPas.entryA.vagas_ofertadas} (${commonPas.entryA.vagas_nao_preenchidas ?? 0} sobra)`
                                            : '—'
                                    }
                                    valueB={
                                        commonPas.entryB?.vagas_ofertadas != null
                                            ? `${commonPas.entryB.vagas_ofertadas} (${commonPas.entryB.vagas_nao_preenchidas ?? 0} sobra)`
                                            : '—'
                                    }
                                    diff={compareVal(
                                        commonPas.entryA?.vagas_ofertadas,
                                        commonPas.entryB?.vagas_ofertadas,
                                        'higher_is_better',
                                        { compatible: commonPas.compatible, decimals: 0 }
                                    )}
                                />
                                <CompareRow
                                    label={`Corte Vestibular Tradicional (${QUOTA_CHOICES.find(([id]) => id === quotaId)?.[1] ?? quotaId})`}
                                    helpTopic={COMPARATOR_HELP_TOPICS.corte_vestibular}
                                    hint={
                                        commonVest.edition
                                            ? `Edição: VestUnB ${commonVest.edition}`
                                            : undefined
                                    }
                                    valueA={
                                        commonVest.scoreA !== null
                                            ? formatPasScore(commonVest.scoreA)
                                            : 'Não disponível'
                                    }
                                    valueB={
                                        commonVest.scoreB !== null
                                            ? formatPasScore(commonVest.scoreB)
                                            : 'Não disponível'
                                    }
                                    diff={compareVal(
                                        commonVest.scoreA,
                                        commonVest.scoreB,
                                        'lower_is_better',
                                        {
                                            compatible: commonVest.compatible,
                                            incompatibleReason: commonVest.reason,
                                            decimals: 3
                                        }
                                    )}
                                />
                            </CollapsibleSection>

                            {/* 3. ESTRUTURA CURRICULAR */}
                            <CollapsibleSection
                                id="curriculo"
                                title="3. Estrutura curricular (SIGAA)"
                                subtitle={`Matriz vigente considerando ingresso em ${currentSem}`}
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                {failedCurricula.length > 0 && (
                                    <ErrorCard
                                        message="Não foi possível carregar a matriz dos cursos."
                                        onRetry={() => {
                                            for (const query of failedCurricula)
                                                void query.refetch();
                                        }}
                                    />
                                )}
                                <CompareRow
                                    label="Matriz curricular vigente"
                                    helpTopic={COMPARATOR_HELP_TOPICS.matriz_vigente}
                                    valueA={
                                        currSumA
                                            ? `${currSumA.matrixCode} (${currSumA.validFrom})`
                                            : missingMatrix(curriculumA)
                                    }
                                    valueB={
                                        currSumB
                                            ? `${currSumB.matrixCode} (${currSumB.validFrom})`
                                            : missingMatrix(curriculumB)
                                    }
                                />
                                <CompareRow
                                    label="Carga horária total (~créditos)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.carga_horaria}
                                    valueA={
                                        currSumA?.totalWorkload != null
                                            ? `${currSumA.totalWorkload}h (~${currSumA.creditsApprox} cr)`
                                            : '—'
                                    }
                                    valueB={
                                        currSumB?.totalWorkload != null
                                            ? `${currSumB.totalWorkload}h (~${currSumB.creditsApprox} cr)`
                                            : '—'
                                    }
                                    diff={compareVal(
                                        currSumA?.totalWorkload,
                                        currSumB?.totalWorkload,
                                        'neutral_only',
                                        { decimals: 0, unitSuffix: 'h' }
                                    )}
                                />
                                <CompareRow
                                    label="Obrigatórias / Optativas mínimas"
                                    helpTopic={COMPARATOR_HELP_TOPICS.obrigatorias_optativas}
                                    valueA={
                                        currSumA
                                            ? `${currSumA.requiredWorkload ?? '—'}h / ${currSumA.optionalMinWorkload ?? '—'}h`
                                            : '—'
                                    }
                                    valueB={
                                        currSumB
                                            ? `${currSumB.requiredWorkload ?? '—'}h / ${currSumB.optionalMinWorkload ?? '—'}h`
                                            : '—'
                                    }
                                />
                                <CompareRow
                                    label="Complementares mín. / Máx. módulo livre"
                                    helpTopic={COMPARATOR_HELP_TOPICS.complementares_modulo_livre}
                                    valueA={
                                        currSumA
                                            ? `${currSumA.complementaryMinWorkload ?? '—'}h / ${currSumA.electiveMaxWorkload ?? '—'}h`
                                            : '—'
                                    }
                                    valueB={
                                        currSumB
                                            ? `${currSumB.complementaryMinWorkload ?? '—'}h / ${currSumB.electiveMaxWorkload ?? '—'}h`
                                            : '—'
                                    }
                                />
                                <CompareRow
                                    label="Duração prevista (mín. – máx. semestres)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.duracao_curso}
                                    valueA={
                                        currSumA?.minSemesters != null
                                            ? `${currSumA.minSemesters} a ${currSumA.maxSemesters ?? '—'} sem.`
                                            : '—'
                                    }
                                    valueB={
                                        currSumB?.minSemesters != null
                                            ? `${currSumB.minSemesters} a ${currSumB.maxSemesters ?? '—'} sem.`
                                            : '—'
                                    }
                                />
                                <CompareRow
                                    label="TCC / Estágio na matriz obrigatória"
                                    helpTopic={COMPARATOR_HELP_TOPICS.tcc_estagio}
                                    valueA={
                                        currSumA
                                            ? `TCC: ${currSumA.hasTccRequired ? 'Sim' : 'Não listado'} · Estágio: ${currSumA.hasEstagioRequired ? 'Sim' : 'Não listado'}`
                                            : '—'
                                    }
                                    valueB={
                                        currSumB
                                            ? `TCC: ${currSumB.hasTccRequired ? 'Sim' : 'Não listado'} · Estágio: ${currSumB.hasEstagioRequired ? 'Sim' : 'Não listado'}`
                                            : '—'
                                    }
                                />
                            </CollapsibleSection>

                            {/* 4. DESEMPENHO ACADÊMICO */}
                            <CollapsibleSection
                                id="desempenho"
                                title="4. Desempenho acadêmico em disciplinas (DPO)"
                                subtitle={
                                    dpoComparison.year
                                        ? `Ano-base em comum: ${dpoComparison.year}${metA?.preliminar || metB?.preliminar ? ' (prévia)' : ''}`
                                        : 'Comparação condicionada aos anos disponíveis no Anuário'
                                }
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                <CompareRow
                                    label="Aprovação em disciplinas (%)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.aprovacao_disciplinas}
                                    valueA={formatIndicatorPercent(
                                        metA?.disciplinas?.taxa_aprovacao
                                    )}
                                    valueB={formatIndicatorPercent(
                                        metB?.disciplinas?.taxa_aprovacao
                                    )}
                                    diff={compareVal(
                                        metA?.disciplinas?.taxa_aprovacao,
                                        metB?.disciplinas?.taxa_aprovacao,
                                        'higher_is_better',
                                        {
                                            compatible: dpoComparison.compatible,
                                            incompatibleReason: dpoComparison.reason,
                                            unitSuffix: 'p.p.'
                                        }
                                    )}
                                />
                                <CompareRow
                                    label="Reprovação em disciplinas (%)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.reprovacao_disciplinas}
                                    valueA={formatIndicatorPercent(
                                        metA?.disciplinas?.taxa_reprovacao
                                    )}
                                    valueB={formatIndicatorPercent(
                                        metB?.disciplinas?.taxa_reprovacao
                                    )}
                                    diff={compareVal(
                                        metA?.disciplinas?.taxa_reprovacao,
                                        metB?.disciplinas?.taxa_reprovacao,
                                        'lower_is_better',
                                        {
                                            compatible: dpoComparison.compatible,
                                            incompatibleReason: dpoComparison.reason,
                                            unitSuffix: 'p.p.'
                                        }
                                    )}
                                />
                                <CompareRow
                                    label="Trancamento de disciplinas (%)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.trancamento_disciplinas}
                                    valueA={formatIndicatorPercent(
                                        metA?.disciplinas?.taxa_trancamento
                                    )}
                                    valueB={formatIndicatorPercent(
                                        metB?.disciplinas?.taxa_trancamento
                                    )}
                                    diff={compareVal(
                                        metA?.disciplinas?.taxa_trancamento,
                                        metB?.disciplinas?.taxa_trancamento,
                                        'lower_is_better',
                                        {
                                            compatible: dpoComparison.compatible,
                                            incompatibleReason: dpoComparison.reason,
                                            unitSuffix: 'p.p.'
                                        }
                                    )}
                                />
                                <CompareRow
                                    label="Total de matrículas em disciplinas"
                                    helpTopic={COMPARATOR_HELP_TOPICS.matriculas_disciplinas}
                                    valueA={formatIndicatorNumber(metA?.disciplinas?.matriculas)}
                                    valueB={formatIndicatorNumber(metB?.disciplinas?.matriculas)}
                                />
                            </CollapsibleSection>

                            {/* 5. PERMANÊNCIA E CONCLUSÃO */}
                            <CollapsibleSection
                                id="permanencia"
                                title="5. Permanência e conclusão (Anuário DPO)"
                                subtitle="Estudantes ativos, evasão anual, bolsas, inclusão e razão transversal"
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                <CompareRow
                                    label="Ano-base DPO comparado"
                                    helpTopic={COMPARATOR_HELP_TOPICS.dado_preliminar}
                                    valueA={
                                        metA
                                            ? `${metA.ano}${metA.preliminar ? ' (preliminar)' : ''}`
                                            : 'Sem dados'
                                    }
                                    valueB={
                                        metB
                                            ? `${metB.ano}${metB.preliminar ? ' (preliminar)' : ''}`
                                            : 'Sem dados'
                                    }
                                />
                                <CompareRow
                                    label="Matriculados ativos"
                                    helpTopic={COMPARATOR_HELP_TOPICS.matriculados_ativos}
                                    valueA={formatIndicatorNumber(metA?.matriculados)}
                                    valueB={formatIndicatorNumber(metB?.matriculados)}
                                />
                                <CompareRow
                                    label="Ingressantes / Concluintes no ano"
                                    helpTopic={COMPARATOR_HELP_TOPICS.ingressantes_concluintes}
                                    valueA={`${formatIndicatorNumber(metA?.ingressantes)} / ${formatIndicatorNumber(metA?.concluintes)}`}
                                    valueB={`${formatIndicatorNumber(metB?.ingressantes)} / ${formatIndicatorNumber(metB?.concluintes)}`}
                                />
                                <CompareRow
                                    label="Formados por 100 ingressantes (NÃO é conclusão de turma)"
                                    hint="Razão transversal do ano-base; não mede acompanhamento longitudinal de coorte."
                                    helpTopic={COMPARATOR_HELP_TOPICS.formados_por_100}
                                    valueA={formatIndicatorPercent(formadosA)}
                                    valueB={formatIndicatorPercent(formadosB)}
                                    diff={compareVal(formadosA, formadosB, 'neutral_only', {
                                        compatible: dpoComparison.compatible,
                                        incompatibleReason: dpoComparison.reason
                                    })}
                                />
                                <CompareRow
                                    label="Evasão anual (desvinculados / 100 matrículas)"
                                    helpTopic={COMPARATOR_HELP_TOPICS.evasao_anual}
                                    valueA={formatIndicatorPercent(metA?.taxa_evasao)}
                                    valueB={formatIndicatorPercent(metB?.taxa_evasao)}
                                    diff={compareVal(
                                        metA?.taxa_evasao,
                                        metB?.taxa_evasao,
                                        'lower_is_better',
                                        {
                                            compatible: dpoComparison.compatible,
                                            incompatibleReason: dpoComparison.reason,
                                            unitSuffix: 'p.p.'
                                        }
                                    )}
                                />
                                <CompareRow
                                    label="Estudantes PcD / Bolsas de pesquisa"
                                    helpTopic={COMPARATOR_HELP_TOPICS.pcd_bolsas}
                                    valueA={`${formatIndicatorNumber(metA?.pcd)} / ${formatIndicatorNumber(metA?.bolsas_pesquisa)}`}
                                    valueB={`${formatIndicatorNumber(metB?.pcd)} / ${formatIndicatorNumber(metB?.bolsas_pesquisa)}`}
                                />
                            </CollapsibleSection>

                            {/* 6. EVOLUÇÃO HISTÓRICA */}
                            <CollapsibleSection
                                id="historico"
                                title="6. Evolução histórica"
                                subtitle="Trajetória comparada por ciclo do PAS ou ano-base do DPO"
                                openSections={openSections}
                                onToggle={toggleSection}
                            >
                                <div className="flex flex-wrap items-center gap-1.5 py-2">
                                    {(
                                        [
                                            ['pas', 'Corte PAS'],
                                            ['evasao', 'Evasão anual (%)'],
                                            ['aprovacao', 'Aprovação (%)'],
                                            ['matriculados', 'Matriculados']
                                        ] as const
                                    ).map(([id, lbl]) => (
                                        <Button
                                            key={id}
                                            type="button"
                                            size="xs"
                                            variant={chartMetric === id ? 'default' : 'outline'}
                                            aria-pressed={chartMetric === id}
                                            onClick={() => setChartMetric(id)}
                                        >
                                            {lbl}
                                        </Button>
                                    ))}
                                    <HelpHint
                                        topic={
                                            {
                                                pas: COMPARATOR_HELP_TOPICS.nota_corte,
                                                evasao: COMPARATOR_HELP_TOPICS.evasao_anual,
                                                aprovacao:
                                                    COMPARATOR_HELP_TOPICS.aprovacao_disciplinas,
                                                matriculados:
                                                    COMPARATOR_HELP_TOPICS.matriculados_ativos
                                            }[chartMetric]
                                        }
                                        compact
                                    />
                                </div>

                                {seriesData.length === 0 ? (
                                    <p className="py-4 text-center text-xs text-muted-foreground">
                                        Sem pontos históricos para exibir esse gráfico para os
                                        cursos escolhidos.
                                    </p>
                                ) : (
                                    <div className="py-2">
                                        <ChartContainer
                                            config={SERIES_CHART_CONFIG}
                                            className="h-56 w-full"
                                        >
                                            <LineChart
                                                data={seriesData}
                                                margin={{ top: 10, right: 20, left: 0, bottom: 4 }}
                                            >
                                                <CartesianGrid
                                                    strokeDasharray="3 3"
                                                    vertical={false}
                                                />
                                                <XAxis dataKey="periodo" fontSize={11} />
                                                <YAxis fontSize={11} width={45} />
                                                <ChartTooltip content={<ChartTooltipContent />} />
                                                <Line
                                                    type="linear"
                                                    dataKey="valorA"
                                                    name={`A · ${courseA?.name ?? 'Curso A'}`}
                                                    style={{ stroke: 'var(--info)' }}
                                                    stroke="var(--info)"
                                                    strokeWidth={2.5}
                                                    connectNulls
                                                    dot={{
                                                        r: 3.5,
                                                        fill: 'var(--card)',
                                                        stroke: 'var(--info)',
                                                        strokeWidth: 2
                                                    }}
                                                />
                                                <Line
                                                    type="linear"
                                                    dataKey="valorB"
                                                    name={`B · ${courseB?.name ?? 'Curso B'}`}
                                                    style={{ stroke: 'var(--warning)' }}
                                                    stroke="var(--warning)"
                                                    strokeWidth={2.5}
                                                    connectNulls
                                                    dot={{
                                                        r: 3.5,
                                                        fill: 'var(--card)',
                                                        stroke: 'var(--warning)',
                                                        strokeWidth: 2
                                                    }}
                                                />
                                            </LineChart>
                                        </ChartContainer>
                                    </div>
                                )}
                            </CollapsibleSection>
                        </div>
                    )}
                </>
            )}

            {!explore && !hasBoth && (
                <Card className="flex flex-col gap-2 p-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                        <BarChart3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        <span>
                            Selecione dois cursos acima (inclusive o mesmo curso em turnos ou campi
                            diferentes) para abrir o painel comparativo completo.
                        </span>
                    </div>
                    <Link
                        to="/simulador-pas"
                        className="shrink-0 font-medium text-primary hover:underline"
                    >
                        Ir para Simulador do PAS →
                    </Link>
                </Card>
            )}
        </div>
    );
}
