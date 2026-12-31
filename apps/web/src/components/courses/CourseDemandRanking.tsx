import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { ErrorCard, StaleDataNotice } from '#/components/ErrorState';
import { Card } from '#/components/ui/card';
import { courseCampusLabel } from '#/lib/course-search';
import { titleCase } from '#/lib/profile';
import { allCoursesCatalogQueryOptions } from '#/queries/courses';
import { coursesIndicatorsSummaryQueryOptions } from '#/queries/indicators';

type RankingMode = 'maior' | 'menor' | 'vagas';

const MODE_LABELS: Record<RankingMode, string> = {
    maior: 'Maior concorrência',
    menor: 'Menor concorrência',
    vagas: 'Vagas sem preencher'
};

const DEFAULT_CAMPI = ['Darcy Ribeiro', 'Gama (FCTE)', 'Ceilândia (FCE)', 'Planaltina (FUP)'];

function isRankingMode(value: string): value is RankingMode {
    return value === 'maior' || value === 'menor' || value === 'vagas';
}

/** Ranking de cursos só com dados públicos do Cebraspe (nada pessoal, ninguém identificado). */
export function CourseDemandRanking() {
    const [mode, setMode] = useState<RankingMode>('maior');
    const [campus, setCampus] = useState('todos');
    const courses = useQuery(allCoursesCatalogQueryOptions);
    const indicators = useQuery(coursesIndicatorsSummaryQueryOptions);

    const campi = useMemo(() => {
        const extra = new Set<string>();
        for (const course of courses.data ?? []) {
            const label = courseCampusLabel(course);
            if (!DEFAULT_CAMPI.includes(label)) extra.add(label);
        }
        return [...DEFAULT_CAMPI, ...[...extra].toSorted((a, b) => a.localeCompare(b, 'pt-BR'))];
    }, [courses.data]);

    const rows = useMemo(() => {
        const summaries = indicators.data?.courses ?? {};
        const list = (courses.data ?? [])
            .map((course) => {
                const summary = summaries[String(course.id)];
                if (!summary) return null;
                return {
                    course,
                    campus: courseCampusLabel(course),
                    demand: summary.demanda_pas ?? null,
                    seats: summary.vagas_pas ?? null,
                    unfilled: summary.vagas_nao_preenchidas_pas ?? 0,
                    cycle: summary.pas_cycle ?? null
                };
            })
            .filter((row): row is NonNullable<typeof row> => row !== null)
            .filter((row) => campus === 'todos' || row.campus === campus);
        const filtered =
            mode === 'vagas'
                ? list.filter((row) => row.unfilled > 0)
                : list.filter((row) => row.demand !== null);
        return filtered
            .toSorted((a, b) => {
                if (mode === 'vagas') return b.unfilled - a.unfilled;
                const diff = (b.demand ?? 0) - (a.demand ?? 0);
                return mode === 'maior' ? diff : -diff;
            })
            .slice(0, 10);
    }, [courses.data, indicators.data, mode, campus]);

    if (courses.isPending || indicators.isPending) return null;
    if (courses.isLoadingError || indicators.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível carregar a concorrência e as vagas dos cursos."
                onRetry={() => {
                    for (const query of [courses, indicators])
                        if (query.isLoadingError) void query.refetch();
                }}
            />
        );

    return (
        <Card className="flex flex-col gap-3 p-4 text-xs">
            <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-foreground">
                    Concorrência e vagas dos cursos
                </h2>
                <p className="text-[11px] text-muted-foreground">
                    Dados públicos do último ciclo do PAS disponível em cada curso (candidatos por
                    vaga e vagas que ficaram sem preencher). Não identifica ninguém.
                </p>
                {(courses.isError || indicators.isError) && (
                    <StaleDataNotice subject="a concorrência" className="text-xs" />
                )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                    aria-label="Critério do ranking de cursos"
                    value={mode}
                    onChange={(event) => {
                        const value = event.target.value;
                        if (isRankingMode(value)) setMode(value);
                    }}
                    className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                >
                    {Object.entries(MODE_LABELS).map(([id, label]) => (
                        <option key={id} value={id}>
                            {label}
                        </option>
                    ))}
                </select>
                <select
                    aria-label="Campus do ranking de cursos"
                    value={campus}
                    onChange={(event) => setCampus(event.target.value)}
                    className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                >
                    <option value="todos">Todos os campi</option>
                    {campi.map((name) => (
                        <option key={name} value={name}>
                            {name}
                        </option>
                    ))}
                </select>
            </div>
            {rows.length === 0 ? (
                <p className="text-muted-foreground">Nenhum curso com dado neste filtro.</p>
            ) : (
                <ol className="divide-y divide-border">
                    {rows.map((row, index) => (
                        <li
                            key={row.course.id}
                            className="flex items-center justify-between gap-3 py-2"
                        >
                            <div className="flex min-w-0 items-center gap-2.5">
                                <span className="w-5 shrink-0 text-right font-semibold text-primary tabular-nums">
                                    {index + 1}
                                </span>
                                <div className="min-w-0">
                                    <p className="font-medium wrap-anywhere text-foreground">
                                        {row.course.name}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                        {[
                                            row.course.degree,
                                            titleCase(row.course.shift ?? ''),
                                            row.campus
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </p>
                                </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                                {mode === 'vagas' ? (
                                    <strong className="text-info">
                                        {row.unfilled} {row.unfilled === 1 ? 'vaga' : 'vagas'}
                                    </strong>
                                ) : (
                                    <strong className="text-foreground">
                                        {row.demand?.toLocaleString('pt-BR', {
                                            maximumFractionDigits: 2
                                        })}{' '}
                                        c/v
                                    </strong>
                                )}
                                {row.seats !== null && (
                                    <p className="text-[11px] text-muted-foreground">
                                        {row.seats} vagas{row.cycle ? ` · ${row.cycle}` : ''}
                                    </p>
                                )}
                            </div>
                        </li>
                    ))}
                </ol>
            )}
        </Card>
    );
}
