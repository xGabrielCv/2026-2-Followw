import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { ArrowLeftRight, BarChart3, Building2, Download, Info, ShieldCheck } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1, parseAsStringLiteral } from 'nuqs/server';
import { useMemo, useState } from 'react';

import type { SubjectRate } from '#/queries/comparison';

import { CourseDemandRanking } from '#/components/courses/CourseDemandRanking';
import { ErrorCard, ErrorState, sigaaFailure, StaleDataNotice } from '#/components/ErrorState';
import { CohortStandalone } from '#/components/graduation/CohortSection';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { BackHeader } from '#/components/HeaderBar';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { LoadingText } from '#/components/LoadingText';
import { useAccountPlace } from '#/components/profile/account-place';
import { SearchField } from '#/components/SearchField';
import { TabFilter } from '#/components/TabFilter';
import { Button, buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { entryUnreliable } from '#/lib/cohort';
import { difference, insights } from '#/lib/comparison';
import {
    preliminaryQueryParam,
    resolveEffectiveDpoPreliminary,
    saveDpoPreliminaryMode,
    useDpoPreliminaryMode
} from '#/lib/dpo-preliminary';
import { downloadOpenData } from '#/lib/open-data';
import { cn } from '#/lib/shadcn';
import {
    ORIGIN_LABELS,
    type ResolvedOrigin,
    STATISTICS_SOURCE_LABELS,
    resolveComparisonData,
    useStatisticsSource
} from '#/lib/statistics-source';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { comparisonQueryOptions } from '#/queries/comparison';
import {
    type CourseYearMetrics,
    type UnbDashboardSummary,
    formatIndicatorNumber,
    formatIndicatorPercent
} from '#/queries/indicators';
import { meQueryOptions } from '#/queries/me';
import { useUserSettings } from '#/queries/settings';
import { covered, takenCodes } from '#/queries/subjects';

const SCOPES = ['course', 'unb', 'turma'] as const;
const parsers = { escopo: parseAsStringLiteral(SCOPES).withDefault('course') };

export const Route = createFileRoute('/_app/estatisticas')({
    validateSearch: createStandardSchemaV1(parsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Estatísticas comparadas | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/mais" title="Estatísticas comparadas" />
    },
    errorComponent: ErrorState,
    component: EstatisticasPage
});

function EstatisticasPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    return user ? <Compare courseId={user.course?.id} /> : <LoginPromptCard />;
}

const pct = (value: number | null | undefined) =>
    value == null ? '—' : `${value.toLocaleString('pt-BR')}%`;

function Compare({ courseId }: { courseId?: number }) {
    const [{ escopo }, setSearch] = useQueryStates(parsers, { history: 'replace', scroll: false });
    const view = courseId ? escopo : 'unb';
    const scope = view === 'unb' ? 'unb' : 'course';
    const {
        config,
        dpoPreliminaryEnabled,
        campusRadar,
        retentionRanking,
        courseCompare,
        demandRanking
    } = useAppConfig();
    const dpoMode = useDpoPreliminaryMode();
    const preliminary = resolveEffectiveDpoPreliminary(dpoMode, config);
    const prelimParam = preliminaryQueryParam(dpoMode);
    const hydrated = useHydrated();
    const history = useQuery(allClassroomsQueryOptions);
    const data = useQuery(
        comparisonQueryOptions(scope === 'course' ? courseId : undefined, prelimParam)
    );
    const settings = useUserSettings();
    const sourceMode = useStatisticsSource();
    const place = useAccountPlace('statistics_source');
    const pending = usePendingSubjects();

    if (!hydrated || data.isPending || history.isPending)
        return <LoadingText>Juntando seus dados e as médias gerais...</LoadingText>;
    if (history.isLoadingError)
        return (
            <ErrorCard message={sigaaFailure(history.error)} onRetry={() => history.refetch()} />
        );
    if (data.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível carregar as médias gerais."
                onRetry={() => data.refetch()}
            />
        );

    const { comparison: effective, originByCode } = resolveComparisonData(data.data, sourceMode);
    const result = insights(history.data ?? [], effective, scope, pending);
    const reference = scope === 'course' ? effective.course : effective.unb;
    const label = scope === 'course' ? 'do seu curso' : 'da UnB';

    return (
        <div className="flex flex-col gap-4 pb-8">
            {history.isError && <StaleDataNotice subject="seu histórico" />}
            {data.isError && <StaleDataNotice subject="as médias gerais" />}
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-sm ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p className="text-muted-foreground">
                    A comparação é feita <strong>neste aparelho</strong>: seu histórico não é
                    enviado. Fonte ativa:{' '}
                    <strong className="text-foreground">
                        {STATISTICS_SOURCE_LABELS[sourceMode]}
                    </strong>
                    {place && (
                        <>
                            {' '}
                            (
                            <Link
                                to="/perfil"
                                search={{ conta: place.conta }}
                                className="text-primary underline underline-offset-4"
                            >
                                alterar
                            </Link>
                            )
                        </>
                    )}
                    .{' '}
                    {settings.shareStatistics
                        ? 'Suas turmas contribuem, sem ligação com você.'
                        : 'Você não libera os seus índices, então suas turmas ficam de fora.'}
                </p>
            </Card>
            {courseId && (
                <TabFilter
                    label="Comparar com"
                    value={view}
                    options={SCOPES}
                    labels={{
                        course: 'Meu curso',
                        unb: 'UnB inteira',
                        turma: 'Quem entrou comigo'
                    }}
                    onChange={(value) =>
                        void setSearch({ escopo: value === 'course' ? null : value })
                    }
                />
            )}
            {view === 'turma' ? (
                <CohortStandalone />
            ) : (
                <>
                    <div className="grid grid-cols-2 gap-3">
                        <Tile
                            label="Sua aprovação"
                            value={pct(result.myRate)}
                            tone="text-primary"
                        />
                        <Tile
                            label={`Aprovação média ${label}`}
                            value={pct(reference?.approved)}
                            hint={
                                reference
                                    ? reference.classrooms > 0
                                        ? `${reference.classrooms} ${reference.classrooms === 1 ? 'turma' : 'turmas'} no Followw`
                                        : 'Histórico Tamburetei / DPO'
                                    : 'Sem dados ainda'
                            }
                        />
                        <Tile
                            label="Média nas mesmas matérias"
                            value={pct(result.sameSubjectsRate)}
                            hint={`${result.covered} ${result.covered === 1 ? 'matéria sua' : 'matérias suas'} com dados`}
                        />
                        <Tile
                            label={`Reprovação média ${label}`}
                            value={pct(reference?.failed)}
                            tone="text-destructive"
                        />
                    </div>
                    <Summary result={result} label={label} />
                    <InstitutionalPanorama
                        scope={scope}
                        courseIndicators={data.data.course_indicators}
                        dashboard={data.data.dashboard}
                        preliminary={preliminary}
                        dpoPreliminaryEnabled={dpoPreliminaryEnabled}
                        courseCompare={courseCompare}
                    />
                    {campusRadar &&
                        data.data.dashboard?.resumo_campi &&
                        data.data.dashboard.resumo_campi.length > 0 && (
                            <CampusRadarSection dashboard={data.data.dashboard} />
                        )}
                    {demandRanking && <CourseDemandRanking />}
                    {retentionRanking && effective.subjects.length > 0 && (
                        <RetentionRankingCard
                            subjects={effective.subjects}
                            originByCode={originByCode}
                        />
                    )}
                    <SubjectList
                        title="Mais difíceis que você já passou"
                        empty="Nenhuma matéria aprovada com índices ainda."
                        items={result.hardestPassed}
                    />
                    <SubjectList
                        title={`Mais reprovam entre as obrigatórias que faltam (${label})`}
                        empty="Sem índices das matérias que faltam."
                        items={result.hardestAhead}
                    />
                    {effective.subjects.length > 0 && (
                        <OpenDataCard
                            scope={scope}
                            subjects={effective.subjects}
                            originByCode={originByCode}
                        />
                    )}
                </>
            )}
            <p className="flex gap-2 px-1 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Cada turma pesa igual nas médias, e a cobertura cresce conforme mais alunos liberam
                os índices. Não há comparação de IRA nem de ritmo com outros alunos: isso exigiria
                mandar dados seus para a nuvem.{' '}
                <Link to="/perfil/dados" className="text-primary underline underline-offset-4">
                    Uso de dados
                </Link>
            </p>
        </div>
    );
}

/** Os códigos da matriz do aluno que ainda não foram cumpridos nem estão em curso. */
function usePendingSubjects(): ReadonlySet<string> | undefined {
    const { matrix, history, completedCodes } = useGraduationData();
    return useMemo(() => {
        if (!matrix || !history) return undefined;
        const taken = takenCodes(history, new Set(completedCodes));
        // só as obrigatórias: optativa que não foi cursada não "falta"
        const subjects = matrix.periods
            .filter((period) => period.period > 0)
            .flatMap((period) => period.subjects);
        return new Set(
            subjects.filter((subject) => !covered(taken, subject)).map((subject) => subject.code)
        );
    }, [matrix, history, completedCodes]);
}

function CourseExtraDpoDetails({
    courseIndicators,
    admission,
    admissionFromArea
}: {
    courseIndicators: CourseYearMetrics;
    admission: CourseYearMetrics['ingresso_vias'] | null | undefined;
    admissionFromArea: boolean;
}) {
    if (!(admission && (admission.total ?? 0) > 0) && !courseIndicators.disciplinas) return null;
    return (
        <div className="flex flex-col gap-3">
            {admission && (admission.total ?? 0) > 0 && (
                <div className="rounded-lg border border-border p-2.5">
                    <p className="mb-1.5 font-semibold text-foreground">
                        Vias de ingresso ({courseIndicators.ano}
                        {admissionFromArea ? ` · área ${courseIndicators.area}` : ''})
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 text-muted-foreground sm:grid-cols-4">
                        <span>Vestibular: {formatIndicatorNumber(admission.vestibular)}</span>
                        <span>PAS: {formatIndicatorNumber(admission.pas)}</span>
                        <span>ENEM: {formatIndicatorNumber(admission.enem)}</span>
                        <span>Outras: {formatIndicatorNumber(admission.outras)}</span>
                    </div>
                </div>
            )}
            {courseIndicators.disciplinas && (
                <div className="rounded-lg border border-border p-2.5">
                    <p className="mb-1.5 font-semibold text-foreground">
                        Rendimento oficial nas disciplinas do curso ({courseIndicators.ano})
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground tabular-nums">
                        <span>
                            Matrículas:{' '}
                            <strong className="text-foreground">
                                {formatIndicatorNumber(courseIndicators.disciplinas.matriculas)}
                            </strong>
                        </span>
                        <span>
                            Aprovação:{' '}
                            <strong className="text-primary">
                                {formatIndicatorPercent(
                                    courseIndicators.disciplinas.taxa_aprovacao
                                )}
                            </strong>
                        </span>
                        {courseIndicators.disciplinas.taxa_reprovacao != null && (
                            <span>
                                Reprovação:{' '}
                                <strong className="text-destructive">
                                    {formatIndicatorPercent(
                                        courseIndicators.disciplinas.taxa_reprovacao
                                    )}
                                </strong>
                            </span>
                        )}
                        {courseIndicators.disciplinas.taxa_trancamento != null && (
                            <span>
                                Trancamentos:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorPercent(
                                        courseIndicators.disciplinas.taxa_trancamento
                                    )}
                                </strong>
                            </span>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function CampusRadarSection({ dashboard }: { dashboard: UnbDashboardSummary }) {
    const campi = dashboard.resumo_campi ?? [];
    if (!campi.length) return null;
    return (
        <Card className="flex flex-col gap-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Building2 className="size-4 text-primary" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-foreground">
                        Radar DPO por campus ({dashboard.ano_referencia ?? 'UnB'})
                    </h2>
                </div>
                <span className="text-[11px] text-muted-foreground">
                    Anuário Estatístico DPO/UnB direto
                </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {campi.map((item) => (
                    <div
                        key={item.campus}
                        className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3 tabular-nums"
                    >
                        <div className="flex items-baseline justify-between gap-2">
                            <strong className="text-sm text-foreground">{item.campus}</strong>
                            {item.cursos_count != null && (
                                <span className="text-[11px] text-muted-foreground">
                                    {item.cursos_count} cursos
                                </span>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-muted-foreground">
                            <span>
                                Ativos:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorNumber(item.matriculados)}
                                </strong>
                            </span>
                            <span>
                                Evasão:{' '}
                                <strong className="text-destructive">
                                    {formatIndicatorPercent(item.taxa_evasao)}
                                </strong>
                            </span>
                            {item.ingressantes != null && (
                                <span>
                                    Ingressantes:{' '}
                                    <strong className="text-foreground">
                                        {formatIndicatorNumber(item.ingressantes)}
                                    </strong>
                                </span>
                            )}
                            {item.concluintes != null && (
                                <span>
                                    Concluintes:{' '}
                                    <strong className="text-foreground">
                                        {formatIndicatorNumber(item.concluintes)}
                                    </strong>
                                </span>
                            )}
                            {item.taxa_aprovacao != null && (
                                <span>
                                    Aprovação disc.:{' '}
                                    <strong className="text-primary">
                                        {formatIndicatorPercent(item.taxa_aprovacao)}
                                    </strong>
                                </span>
                            )}
                            {(item.pcd != null || item.bolsas_pesquisa != null) && (
                                <span>
                                    {[
                                        item.pcd != null &&
                                            `PcD ${formatIndicatorNumber(item.pcd)}`,
                                        item.bolsas_pesquisa != null &&
                                            `Bolsas ${formatIndicatorNumber(item.bolsas_pesquisa)}`
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </span>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </Card>
    );
}

function RetentionRankingCard({
    subjects,
    originByCode
}: {
    subjects: SubjectRate[];
    originByCode: Map<string, ResolvedOrigin>;
}) {
    const [q, setQ] = useState('');
    const [sortBy, setSortBy] = useState<'failed' | 'approved' | 'dropped'>('failed');

    const filtered = useMemo(() => {
        const needle = q.trim().toLowerCase();
        const base = needle
            ? subjects.filter(
                  (item) =>
                      item.code.toLowerCase().includes(needle) ||
                      item.name.toLowerCase().includes(needle)
              )
            : subjects;
        return [...base]
            .toSorted((a, b) => b.rates[sortBy] - a.rates[sortBy] || a.code.localeCompare(b.code))
            .slice(0, 20);
    }, [subjects, q, sortBy]);

    return (
        <Card className="flex flex-col gap-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                    Ranking público de aprovação e retenção
                </h2>
                <select
                    aria-label="Ordenar ranking de disciplinas"
                    value={sortBy}
                    onChange={(event) => {
                        const val = event.target.value;
                        if (val === 'failed' || val === 'approved' || val === 'dropped') {
                            setSortBy(val);
                        }
                    }}
                    className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                >
                    <option value="failed">Maior reprovação</option>
                    <option value="approved">Maior aprovação</option>
                    <option value="dropped">Maior trancamento</option>
                </select>
            </div>
            <SearchField
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="Filtrar disciplina por código ou nome"
                aria-label="Filtrar disciplina por código ou nome"
            />
            <ul className="divide-y divide-border">
                {filtered.map((item) => {
                    const origin = originByCode.get(item.code) ?? 'followw';
                    return (
                        <li
                            key={item.code}
                            className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"
                        >
                            <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">
                                    <span className="font-semibold text-primary">{item.code}</span>{' '}
                                    · {item.name}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    {ORIGIN_LABELS[origin]}
                                </p>
                            </div>
                            <div className="flex shrink-0 gap-3 tabular-nums">
                                <span className="text-primary">
                                    Aprov. {pct(item.rates.approved)}
                                </span>
                                <span className="text-destructive">
                                    Repr. {pct(item.rates.failed)}
                                </span>
                                <span className="text-muted-foreground">
                                    Tranc. {pct(item.rates.dropped)}
                                </span>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
}

function InstitutionalPanorama({
    scope,
    courseIndicators,
    dashboard,
    preliminary,
    dpoPreliminaryEnabled,
    courseCompare
}: {
    scope: 'course' | 'unb';
    courseIndicators?: CourseYearMetrics | null;
    dashboard?: UnbDashboardSummary | null;
    preliminary: boolean;
    dpoPreliminaryEnabled: boolean;
    courseCompare: boolean;
}) {
    if (scope === 'course' && courseIndicators) {
        const admission = courseIndicators.ingresso_vias_area ?? courseIndicators.ingresso_vias;
        const admissionFromArea =
            courseIndicators.ingresso_vias_area != null && Boolean(courseIndicators.area);
        return (
            <Card className="flex flex-col gap-3 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-foreground">
                            <BarChart3
                                className="mr-2 inline size-4 align-[-3px] text-primary"
                                aria-hidden="true"
                            />
                            Panorama institucional do curso (DPO/UnB · {courseIndicators.ano})
                        </h2>
                        {courseIndicators.preliminar && (
                            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                                Prévia / Preliminar · Ed. {courseIndicators.ano + 1}
                            </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {dpoPreliminaryEnabled && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    saveDpoPreliminaryMode(preliminary ? 'fechados' : 'incluir')
                                }
                            >
                                {preliminary ? 'Só anos fechados' : 'Incluir prévia'}
                            </Button>
                        )}
                        {courseCompare && (
                            <Link
                                to="/comparar-cursos"
                                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                            >
                                <ArrowLeftRight aria-hidden="true" />
                                Comparar cursos
                            </Link>
                        )}
                    </div>
                </div>
                {courseIndicators.preliminar && (
                    <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-950 dark:text-amber-100">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            Edição em caráter de <strong>Prévia / Preliminar</strong>: o 2º semestre
                            ainda não fechou e a evasão anual herda o último ano consolidado pelo
                            DPO.
                        </span>
                    </p>
                )}
                <dl className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Matriculados</dt>
                        <dd className="text-base font-bold tabular-nums">
                            {formatIndicatorNumber(courseIndicators.matriculados)}
                        </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Concluintes</dt>
                        <dd className="text-base font-bold tabular-nums">
                            {formatIndicatorNumber(courseIndicators.concluintes)}
                        </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Formados por 100 ingressantes</dt>
                        <dd className="text-base font-bold text-primary tabular-nums">
                            {formatIndicatorPercent(
                                courseIndicators.taxa_sucesso ?? courseIndicators.taxa_sucesso_area
                            )}
                        </dd>
                        {entryUnreliable(courseIndicators) && (
                            <dd className="mt-0.5 text-[11px] text-muted-foreground">
                                {courseIndicators.area
                                    ? `Ingresso conjunto: valor da área básica de ${courseIndicators.area} (${courseIndicators.cursos_area} cursos).`
                                    : 'Ingresso conjunto: o DPO não separa os ingressantes deste curso.'}
                            </dd>
                        )}
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Taxa de evasão</dt>
                        <dd
                            className={cn(
                                'text-base font-bold tabular-nums',
                                courseIndicators.taxa_evasao != null && 'text-destructive'
                            )}
                        >
                            {formatIndicatorPercent(courseIndicators.taxa_evasao)}
                        </dd>
                    </div>
                </dl>
                <CourseExtraDpoDetails
                    courseIndicators={courseIndicators}
                    admission={admission}
                    admissionFromArea={admissionFromArea}
                />
            </Card>
        );
    }

    if (scope === 'unb' && dashboard) {
        return (
            <Card className="flex flex-col gap-3 p-4 text-xs">
                <div className="flex items-center gap-2">
                    <BarChart3 className="size-4 text-primary" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-foreground">
                        Panorama da UnB
                        {dashboard.ano_referencia
                            ? ` em ${dashboard.ano_referencia}${dashboard.preliminar ? ` (Ed. ${dashboard.ano_referencia + 1} preliminar)` : ''}`
                            : ''}{' '}
                        (Anuário do DPO · {dashboard.total_cursos} cursos)
                    </h2>
                </div>
                <dl className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Alunos ativos no ano</dt>
                        <dd className="text-base font-bold tabular-nums">
                            {formatIndicatorNumber(dashboard.matriculados)}
                        </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Formados no ano</dt>
                        <dd className="text-base font-bold tabular-nums">
                            {formatIndicatorNumber(dashboard.concluintes)}
                        </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">Formados por 100 ingressantes</dt>
                        <dd className="text-base font-bold text-primary tabular-nums">
                            {formatIndicatorPercent(dashboard.taxa_media_formacao)}
                        </dd>
                    </div>
                    <div className="rounded-lg border border-border p-2.5">
                        <dt className="text-muted-foreground">
                            Desligados no ano
                            {dashboard.ano_evasao &&
                            dashboard.ano_referencia &&
                            dashboard.ano_evasao !== dashboard.ano_referencia
                                ? ` (${dashboard.ano_evasao})`
                                : ''}{' '}
                            (% dos registrados)
                        </dt>
                        <dd className="text-base font-bold text-destructive tabular-nums">
                            {formatIndicatorPercent(dashboard.taxa_media_evasao)}
                        </dd>
                    </div>
                    {dashboard.disciplinas && (
                        <div className="col-span-2 rounded-lg border border-border p-2.5">
                            <dt className="text-muted-foreground">
                                Rendimento oficial nas disciplinas da UnB
                            </dt>
                            <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-foreground tabular-nums">
                                <span>
                                    Matrículas:{' '}
                                    <strong>
                                        {formatIndicatorNumber(dashboard.disciplinas.matriculas)}
                                    </strong>
                                </span>
                                <span className="text-primary">
                                    Aprovação:{' '}
                                    <strong>
                                        {formatIndicatorPercent(
                                            dashboard.disciplinas.taxa_aprovacao
                                        )}
                                    </strong>
                                </span>
                                {dashboard.disciplinas.taxa_reprovacao != null && (
                                    <span className="text-destructive">
                                        Reprovação:{' '}
                                        <strong>
                                            {formatIndicatorPercent(
                                                dashboard.disciplinas.taxa_reprovacao
                                            )}
                                        </strong>
                                    </span>
                                )}
                                {dashboard.disciplinas.taxa_trancamento != null && (
                                    <span className="text-muted-foreground">
                                        Trancamentos:{' '}
                                        <strong>
                                            {formatIndicatorPercent(
                                                dashboard.disciplinas.taxa_trancamento
                                            )}
                                        </strong>
                                    </span>
                                )}
                            </dd>
                        </div>
                    )}
                    {dashboard.ingresso_vias && (
                        <div className="col-span-2 rounded-lg border border-border p-2.5">
                            <dt className="text-muted-foreground">Ingressantes por seleção</dt>
                            <dd className="mt-1 grid grid-cols-2 gap-1.5 text-foreground tabular-nums sm:grid-cols-4">
                                <span>
                                    Vestibular:{' '}
                                    <strong>
                                        {formatIndicatorNumber(dashboard.ingresso_vias.vestibular)}
                                    </strong>
                                </span>
                                <span>
                                    PAS:{' '}
                                    <strong>
                                        {formatIndicatorNumber(dashboard.ingresso_vias.pas)}
                                    </strong>
                                </span>
                                <span>
                                    ENEM:{' '}
                                    <strong>
                                        {formatIndicatorNumber(dashboard.ingresso_vias.enem)}
                                    </strong>
                                </span>
                                <span>
                                    Outras:{' '}
                                    <strong>
                                        {formatIndicatorNumber(dashboard.ingresso_vias.outras)}
                                    </strong>
                                </span>
                            </dd>
                        </div>
                    )}
                </dl>
                {dashboard.resumo_campi && dashboard.resumo_campi.length > 0 && (
                    <ul className="divide-y divide-border rounded-lg border border-border">
                        {dashboard.resumo_campi.map((campus) => (
                            <li
                                key={campus.campus}
                                className="flex items-center justify-between gap-2 px-3 py-2"
                            >
                                <span className="font-medium text-foreground">{campus.campus}</span>
                                <span className="shrink-0 text-muted-foreground tabular-nums">
                                    Evasão {formatIndicatorPercent(campus.taxa_evasao)}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                {dashboard.fluxo_estudantes && dashboard.fluxo_estudantes.length > 0 && (
                    <div className="space-y-1.5 rounded-lg border border-border p-3">
                        <p className="font-semibold text-foreground">Evolução anual da UnB</p>
                        <p className="text-muted-foreground">
                            Anos sem evasão não tiveram o desligamento publicado no Anuário; o ano
                            preliminar ainda pode mudar. O DPO muda as colunas de desligamento entre
                            as edições, então compare a evasão de anos distantes com cuidado. Os
                            anos até 2019 vêm dos PDFs do Anuário e trazem só ingresso e formados, e
                            às vezes os ativos.
                        </p>
                        <ul className="divide-y divide-border">
                            {dashboard.fluxo_estudantes.map((year) => (
                                <li
                                    key={year.ano}
                                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 tabular-nums"
                                >
                                    <span className="font-semibold text-foreground">
                                        {year.ano}
                                        {year.preliminar ? ' (preliminar)' : ''}
                                    </span>
                                    <span className="text-muted-foreground">
                                        {formatIndicatorNumber(year.matriculados)} ativos ·{' '}
                                        {formatIndicatorNumber(year.concluintes)} formados ·{' '}
                                        {formatIndicatorNumber(year.ingressantes)} ingressantes ·
                                        form./ingr. {formatIndicatorPercent(year.taxa_formacao)} ·
                                        evasão {formatIndicatorPercent(year.taxa_evasao)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </Card>
        );
    }

    return null;
}

function OpenDataCard({
    scope,
    subjects,
    originByCode
}: {
    scope: string;
    subjects: SubjectRate[];
    originByCode: Map<string, ResolvedOrigin>;
}) {
    const rows = () =>
        subjects.map((item) => {
            const origin = originByCode.get(item.code) ?? 'followw';
            return {
                codigo: item.code,
                disciplina: item.name,
                aprovacao_pct: item.rates.approved,
                reprovacao_pct: item.rates.failed,
                trancamento_pct: item.rates.dropped,
                turmas: item.rates.classrooms,
                fonte: ORIGIN_LABELS[origin]
            };
        });
    return (
        <Card className="flex flex-col gap-3 p-4 text-xs">
            <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">Dados abertos</h2>
                <p className="mt-0.5 text-muted-foreground">
                    Baixe as médias públicas agregadas das matérias ({subjects.length} registros),
                    sem nenhum dado pessoal ou histórico individual.
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => downloadOpenData(`followw-estatisticas-${scope}`, rows(), 'csv')}
                >
                    <Download className="size-3.5" aria-hidden="true" />
                    Exportar CSV
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                        downloadOpenData(`followw-estatisticas-${scope}`, rows(), 'json')
                    }
                >
                    <Download className="size-3.5" aria-hidden="true" />
                    Exportar JSON
                </Button>
            </div>
        </Card>
    );
}

function Tile({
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
        <Card size="sm" className="gap-1 p-3">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className={cn('text-2xl font-bold tabular-nums', tone)}>{value}</span>
            {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </Card>
    );
}

function Summary({ result, label }: { result: ReturnType<typeof insights>; label: string }) {
    const approval = difference(result.myRate, result.sameSubjectsRate);
    const difficulty = difference(result.myDifficulty, result.scopeDifficulty);
    if (!approval && !difficulty) return null;
    return (
        <Card className="gap-2 p-4 text-sm">
            <h2 className="font-semibold">Resumo</h2>
            {approval && (
                <p className="text-muted-foreground">
                    Sua aprovação está <strong className="text-foreground">{approval}</strong> das
                    turmas das mesmas matérias.
                </p>
            )}
            {difficulty && (
                <p className="text-muted-foreground">
                    As matérias que você cursou reprovam em média {pct(result.myDifficulty)}:{' '}
                    <strong className="text-foreground">{difficulty}</strong> {label}.
                </p>
            )}
        </Card>
    );
}

function SubjectList({
    title,
    empty,
    items
}: {
    title: string;
    empty: string;
    items: SubjectRate[];
}) {
    return (
        <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold">{title}</h2>
            {items.length === 0 ? (
                <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground">{empty}</p>
            ) : (
                <Card className="gap-0 divide-y divide-border px-4 py-1">
                    {items.map((item) => (
                        <div key={item.code} className="flex flex-col gap-1.5 py-2.5">
                            <div className="flex items-baseline gap-2 text-sm">
                                <span className="text-xs font-semibold text-primary">
                                    {item.code}
                                </span>
                                <span className="min-w-0 flex-1 truncate font-medium">
                                    {item.name}
                                </span>
                                <span className="text-xs font-semibold text-destructive tabular-nums">
                                    {pct(item.rates.failed)}
                                </span>
                            </div>
                            <span className="sr-only">
                                Reprovação de {pct(item.rates.failed)}
                                {item.rates.classrooms > 0 &&
                                    ` · ${item.rates.classrooms} ${item.rates.classrooms === 1 ? 'turma' : 'turmas'} no Followw`}
                            </span>
                            <div
                                className="h-1.5 overflow-hidden rounded-full bg-muted"
                                aria-hidden="true"
                            >
                                <div
                                    className="h-full rounded-full bg-destructive/70"
                                    style={{ width: `${Math.min(100, item.rates.failed)}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </Card>
            )}
        </section>
    );
}
