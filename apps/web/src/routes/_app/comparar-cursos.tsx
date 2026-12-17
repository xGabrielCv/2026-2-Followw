import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowLeftRight, BarChart3, Download, Info } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1, parseAsInteger } from 'nuqs/server';
import { useState } from 'react';

import type { CourseIndicatorsDetail, CourseYearMetrics } from '#/queries/indicators';

import { ErrorCard, ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { resolveEffectiveDpoPreliminary, useDpoPreliminaryMode } from '#/lib/dpo-preliminary';
import { downloadOpenData } from '#/lib/open-data';
import { titleCase } from '#/lib/profile';
import { menuVisible, useAppConfig } from '#/queries/app-config';
import { coursesQueryOptions, type PublicCourse } from '#/queries/courses';
import {
    courseIndicatorsQueryOptions,
    formatIndicatorNumber,
    formatIndicatorPercent,
    formatPasScore
} from '#/queries/indicators';

const compareSearchParsers = {
    cursoA: parseAsInteger,
    cursoB: parseAsInteger
};

export const Route = createFileRoute('/_app/comparar-cursos')({
    validateSearch: createStandardSchemaV1(compareSearchParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Comparar cursos e turnos | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Comparar cursos e turnos" /> },
    errorComponent: ErrorState,
    component: CompareCoursesPage
});

function CourseSlotPicker({
    slotLabel,
    selectedId,
    onSelect
}: {
    slotLabel: string;
    selectedId: number | null;
    onSelect: (id: number | null) => void;
}) {
    const [q, setQ] = useState('');
    const list = useQuery(coursesQueryOptions(q.trim().length >= 2 ? q.trim() : null, 1));
    const options = list.data?.items ?? [];

    return (
        <Card className="flex flex-col gap-2 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{slotLabel}</span>
                {selectedId != null && (
                    <button
                        type="button"
                        onClick={() => onSelect(null)}
                        className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                        Limpar
                    </button>
                )}
            </div>
            <Input
                type="search"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                placeholder="Filtrar curso por nome (ex.: Engenharia, Direito)"
                aria-label={`Buscar ${slotLabel}`}
                className="h-9 text-xs"
            />
            <select
                aria-label={`Selecionar ${slotLabel}`}
                value={selectedId ? String(selectedId) : ''}
                onChange={(event) => {
                    const next = Number(event.target.value);
                    onSelect(Number.isFinite(next) && next > 0 ? next : null);
                }}
                className="h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            >
                <option value="">Escolha um curso…</option>
                {options.map((item: PublicCourse) => (
                    <option key={item.id} value={String(item.id)}>
                        {titleCase(item.name)} ({item.shift ? titleCase(item.shift) : 'Turno N/D'} ·{' '}
                        {item.unit.code})
                    </option>
                ))}
            </select>
        </Card>
    );
}

function CompareRow({
    label,
    valueA,
    valueB,
    hint
}: {
    label: string;
    valueA: string;
    valueB: string;
    hint?: string;
}) {
    return (
        <div className="grid grid-cols-1 gap-1.5 border-b border-border py-2.5 last:border-b-0 sm:grid-cols-[1.2fr_1fr_1fr] sm:items-center sm:gap-3">
            <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">{label}</p>
                {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
            </div>
            <div className="flex items-center justify-between gap-2 sm:block sm:text-right">
                <span className="text-[11px] text-muted-foreground sm:hidden">Curso A</span>
                <strong className="text-sm text-primary tabular-nums">{valueA}</strong>
            </div>
            <div className="flex items-center justify-between gap-2 sm:block sm:text-right">
                <span className="text-[11px] text-muted-foreground sm:hidden">Curso B</span>
                <strong className="text-sm text-foreground tabular-nums">{valueB}</strong>
            </div>
        </div>
    );
}

function formatMetrics(detail: CourseIndicatorsDetail | undefined): {
    metrics: CourseYearMetrics | null;
    pasText: string;
    vestText: string;
} {
    const metrics = detail?.latest_metrics ?? detail?.historical_metrics?.[0] ?? null;
    const pasText =
        detail?.pas_latest != null
            ? `${formatPasScore(detail.pas_latest)} (${detail.pas_cycle ?? 'PAS'})`
            : 'Não disponível';
    const vestText =
        detail?.vestibular_latest != null
            ? `${formatPasScore(detail.vestibular_latest)} (${detail.vestibular_edition ?? 'VestUnB'})`
            : 'Não disponível';
    return { metrics, pasText, vestText };
}

function CompareCoursesPage() {
    const { config, courseCompare } = useAppConfig();
    const dpoMode = useDpoPreliminaryMode();
    const preliminary = resolveEffectiveDpoPreliminary(dpoMode, config);
    const [{ cursoA, cursoB }, setSearch] = useQueryStates(compareSearchParsers, {
        history: 'replace',
        scroll: false
    });

    const catalogQuery = useQuery(coursesQueryOptions(null, 1));
    const detailA = useQuery({
        ...courseIndicatorsQueryOptions(cursoA ?? 0, undefined, undefined, preliminary),
        enabled: Boolean(cursoA && cursoA > 0)
    });
    const detailB = useQuery({
        ...courseIndicatorsQueryOptions(cursoB ?? 0, undefined, undefined, preliminary),
        enabled: Boolean(cursoB && cursoB > 0)
    });

    if (!courseCompare || !menuVisible(config, 'comparar_cursos')) {
        return (
            <p className="text-sm text-muted-foreground">
                A comparação de cursos está desativada pela administração no momento.
            </p>
        );
    }

    const courses = catalogQuery.data?.items ?? [];
    const nameOf = (id: number | null | undefined, detail: CourseIndicatorsDetail | undefined) => {
        if (!id) return 'Selecione um curso';
        const match = courses.find((item) => item.id === id);
        if (match) {
            return `${titleCase(match.name)} (${match.shift ? titleCase(match.shift) : 'UnB'})`;
        }
        return detail?.pas_history?.[0]?.nome
            ? titleCase(detail.pas_history[0].nome)
            : `Curso #${id}`;
    };

    const a = formatMetrics(detailA.data);
    const b = formatMetrics(detailB.data);
    const hasBoth = Boolean(cursoA && cursoB && detailA.data && detailB.data);

    const exportRows = () => [
        {
            indicador: 'Curso',
            curso_a: nameOf(cursoA, detailA.data),
            curso_b: nameOf(cursoB, detailB.data)
        },
        {
            indicador: 'Nota de corte PAS (Universal)',
            curso_a: a.pasText,
            curso_b: b.pasText
        },
        {
            indicador: 'Nota de corte Vestibular (Universal)',
            curso_a: a.vestText,
            curso_b: b.vestText
        },
        {
            indicador: 'Ano DPO comparado',
            curso_a: a.metrics
                ? `${a.metrics.ano}${a.metrics.preliminar ? ' (prelim.)' : ''}`
                : '—',
            curso_b: b.metrics ? `${b.metrics.ano}${b.metrics.preliminar ? ' (prelim.)' : ''}` : '—'
        },
        {
            indicador: 'Matriculados',
            curso_a: a.metrics?.matriculados ?? null,
            curso_b: b.metrics?.matriculados ?? null
        },
        {
            indicador: 'Taxa de formação (%)',
            curso_a: a.metrics?.taxa_sucesso ?? null,
            curso_b: b.metrics?.taxa_sucesso ?? null
        },
        {
            indicador: 'Taxa de evasão (%)',
            curso_a: a.metrics?.taxa_evasao ?? null,
            curso_b: b.metrics?.taxa_evasao ?? null
        },
        {
            indicador: 'Aprovação oficial em disciplinas (%)',
            curso_a: a.metrics?.disciplinas?.taxa_aprovacao ?? null,
            curso_b: b.metrics?.disciplinas?.taxa_aprovacao ?? null
        }
    ];

    return (
        <div className="flex flex-col gap-4 pb-8">
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-xs ring-primary/20">
                <ArrowLeftRight
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    aria-hidden="true"
                />
                <p className="text-muted-foreground">
                    Compare notas de corte oficiais (PAS e Vestibular Tradicional no Cebraspe) e
                    séries públicas do Anuário DPO/UnB lado a lado, sem necessidade de login.
                </p>
            </Card>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <CourseSlotPicker
                    slotLabel="Curso A"
                    selectedId={cursoA ?? null}
                    onSelect={(id) => void setSearch({ cursoA: id })}
                />
                <CourseSlotPicker
                    slotLabel="Curso B"
                    selectedId={cursoB ?? null}
                    onSelect={(id) => void setSearch({ cursoB: id })}
                />
            </div>

            {catalogQuery.isLoadingError && (
                <ErrorCard
                    message="Não foi possível carregar os cursos."
                    onRetry={() => catalogQuery.refetch()}
                />
            )}

            {(detailA.isLoading || detailB.isLoading) && (
                <LoadingText>Carregando indicadores dos cursos selecionados...</LoadingText>
            )}

            {(detailA.data || detailB.data) && (
                <Card className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-foreground">
                                Comparativo direto
                            </h2>
                            <p className="text-xs text-muted-foreground">
                                {nameOf(cursoA, detailA.data)} × {nameOf(cursoB, detailB.data)}
                            </p>
                        </div>
                        {hasBoth && (
                            <div className="flex flex-wrap gap-1.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        downloadOpenData(
                                            `followw-comparar-${cursoA}-${cursoB}`,
                                            exportRows(),
                                            'csv'
                                        )
                                    }
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    CSV
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        downloadOpenData(
                                            `followw-comparar-${cursoA}-${cursoB}`,
                                            exportRows(),
                                            'json'
                                        )
                                    }
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    JSON
                                </Button>
                            </div>
                        )}
                    </div>

                    {(a.metrics?.preliminar || b.metrics?.preliminar) && (
                        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-950 dark:text-amber-100">
                            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            <span>
                                Pelo menos um dos cursos exibe edição{' '}
                                <strong>Prévia / Preliminar</strong> do DPO (2º semestre parcial e
                                evasão anual herdada). Você pode alternar entre Prévia e Anos
                                Fechados em{' '}
                                <Link to="/perfil" className="underline underline-offset-4">
                                    Perfil › Conta
                                </Link>
                                .
                            </span>
                        </p>
                    )}

                    <div className="hidden grid-cols-[1.2fr_1fr_1fr] gap-3 border-b border-border pb-2 text-[11px] font-semibold text-muted-foreground sm:grid">
                        <span>Indicador</span>
                        <span className="truncate text-right text-primary">
                            {nameOf(cursoA, detailA.data)}
                        </span>
                        <span className="truncate text-right text-foreground">
                            {nameOf(cursoB, detailB.data)}
                        </span>
                    </div>

                    <div className="flex flex-col">
                        <CompareRow
                            label="Corte PAS (Sistema Universal)"
                            hint="Boletins oficiais Cebraspe / fallback Tamburetei"
                            valueA={a.pasText}
                            valueB={b.pasText}
                        />
                        <CompareRow
                            label="Média PAS dos ciclos"
                            valueA={formatPasScore(detailA.data?.pas_average)}
                            valueB={formatPasScore(detailB.data?.pas_average)}
                        />
                        <CompareRow
                            label="Corte Vestibular Tradicional (Universal)"
                            hint="Coleta direta dos boletins Cebraspe"
                            valueA={a.vestText}
                            valueB={b.vestText}
                        />
                        <CompareRow
                            label="Referência DPO"
                            valueA={
                                a.metrics
                                    ? `${a.metrics.ano}${a.metrics.preliminar ? ' (prelim.)' : ''}`
                                    : '—'
                            }
                            valueB={
                                b.metrics
                                    ? `${b.metrics.ano}${b.metrics.preliminar ? ' (prelim.)' : ''}`
                                    : '—'
                            }
                        />
                        <CompareRow
                            label="Matriculados ativos"
                            valueA={formatIndicatorNumber(a.metrics?.matriculados)}
                            valueB={formatIndicatorNumber(b.metrics?.matriculados)}
                        />
                        <CompareRow
                            label="Ingressantes / Concluintes"
                            valueA={`${formatIndicatorNumber(a.metrics?.ingressantes)} / ${formatIndicatorNumber(a.metrics?.concluintes)}`}
                            valueB={`${formatIndicatorNumber(b.metrics?.ingressantes)} / ${formatIndicatorNumber(b.metrics?.concluintes)}`}
                        />
                        <CompareRow
                            label="Formados por 100 ingressantes"
                            valueA={formatIndicatorPercent(
                                a.metrics?.taxa_sucesso ?? a.metrics?.taxa_sucesso_area
                            )}
                            valueB={formatIndicatorPercent(
                                b.metrics?.taxa_sucesso ?? b.metrics?.taxa_sucesso_area
                            )}
                        />
                        <CompareRow
                            label="Taxa de evasão"
                            valueA={formatIndicatorPercent(a.metrics?.taxa_evasao)}
                            valueB={formatIndicatorPercent(b.metrics?.taxa_evasao)}
                        />
                        <CompareRow
                            label="Aprovação em disciplinas (DPO)"
                            valueA={formatIndicatorPercent(a.metrics?.disciplinas?.taxa_aprovacao)}
                            valueB={formatIndicatorPercent(b.metrics?.disciplinas?.taxa_aprovacao)}
                        />
                        <CompareRow
                            label="Estudantes PcD / Bolsas de pesquisa"
                            valueA={`${formatIndicatorNumber(a.metrics?.pcd)} / ${formatIndicatorNumber(a.metrics?.bolsas_pesquisa)}`}
                            valueB={`${formatIndicatorNumber(b.metrics?.pcd)} / ${formatIndicatorNumber(b.metrics?.bolsas_pesquisa)}`}
                        />
                    </div>
                </Card>
            )}

            {!cursoA && !cursoB && (
                <Card className="flex items-center gap-3 p-4 text-xs text-muted-foreground">
                    <BarChart3 className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                        Escolha dois cursos acima (ou turnos diferentes do mesmo curso) para ver o
                        quadro comparativo completo.
                    </span>
                </Card>
            )}
        </div>
    );
}
