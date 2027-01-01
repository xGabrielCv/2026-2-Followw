import { useQuery } from '@tanstack/react-query';
import { Link, useHydrated } from '@tanstack/react-router';
import { Award, BarChart3, Download, ExternalLink, Info } from 'lucide-react';
import { useState } from 'react';

import type {
    CourseIndicatorsDetail,
    CourseYearMetrics,
    CutScoreEntry,
    EnemEditionInfo,
    PasCycleEntry
} from '#/queries/indicators';

import { TileContent, tileClass, tileRow } from '#/components/curriculum/FlowTile';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { fixed } from '#/lib/decimal';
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
    STATISTICS_SOURCE_LABELS,
    resolveComparisonData,
    useStatisticsSource
} from '#/lib/statistics-source';
import { useAppConfig } from '#/queries/app-config';
import { comparisonQueryOptions } from '#/queries/comparison';
import {
    courseIndicatorsQueryOptions,
    formatIndicatorNumber,
    formatIndicatorPercent,
    formatPasScore
} from '#/queries/indicators';
import { stillComing } from '#/queries/load';

export interface CourseIndicatorsDrawerProps {
    courseId: number;
    courseName: string;
    degree?: string | null;
    modality?: string | null;
    /** mais um atalho na mesma linha */
    extra?: React.ReactNode;
}

function slugifyCourse(name: string, fallbackId: number): string {
    const slug = name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    return slug || String(fallbackId);
}

/** Exibe dois cartões públicos (funciona também sem login): Nota de corte PAS e Estatísticas do curso. */
export function CourseIndicatorsDrawer({
    courseId,
    courseName,
    degree,
    modality,
    extra
}: CourseIndicatorsDrawerProps) {
    const hydrated = useHydrated();
    const { config } = useAppConfig();
    const dpoMode = useDpoPreliminaryMode();
    const preliminary = resolveEffectiveDpoPreliminary(dpoMode, config);
    const prelimParam = preliminaryQueryParam(dpoMode);
    const indicators = useQuery(
        courseIndicatorsQueryOptions(courseId, degree, modality, prelimParam)
    );
    const { data } = indicators;
    // em telas estreitas, as notas de corte ocupam uma linha a mais: a altura já fica guardada
    const row = cn('mt-3 max-[359px]:min-h-25', tileRow);
    const coming = !hydrated || stillComing(indicators);
    const alone = extra ? (
        <div className={row}>{extra}</div>
    ) : coming ? (
        <div className={cn(row, 'min-h-21 sm:min-h-12.5')} aria-hidden="true" />
    ) : null;
    if (!hydrated || !data) return alone;

    const history = data.pas_history ?? [];
    const vestHistory = data.vestibular_history ?? [];
    const enemEditions = data.enem_editions ?? [];
    const metricsHistory = data.historical_metrics ?? [];
    const hasCutScores = history.length > 0 || vestHistory.length > 0;
    const hasDpo = metricsHistory.length > 0 || data.latest_metrics != null;
    if (!hasCutScores && !hasDpo) return alone;

    const slugBase = slugifyCourse(courseName, courseId);

    return (
        <div className={row}>
            {hasCutScores && (
                <CoursePasDialog
                    courseName={courseName}
                    slugBase={slugBase}
                    data={data}
                    history={history}
                    vestHistory={vestHistory}
                    enemEditions={enemEditions}
                />
            )}
            <CourseStatisticsDialog
                courseId={courseId}
                courseName={courseName}
                slugBase={slugBase}
                latestMetrics={data.latest_metrics ?? metricsHistory[0] ?? null}
                metricsHistory={metricsHistory}
                preliminary={preliminary}
            />
            {extra}
        </div>
    );
}

const ORIGIN_BADGE_LABELS: Record<'cebraspe-oficial' | 'tamburetei-cache', string> = {
    'cebraspe-oficial': 'Cebraspe (oficial)',
    'tamburetei-cache': 'Tamburetei (cache)'
};

function CoursePasDialog({
    courseName,
    slugBase,
    data,
    history,
    vestHistory,
    enemEditions
}: {
    courseName: string;
    slugBase: string;
    data: CourseIndicatorsDetail;
    history: PasCycleEntry[];
    vestHistory: CutScoreEntry[];
    enemEditions: EnemEditionInfo[];
}) {
    const [open, setOpen] = useState(false);
    const defaultVia: 'pas' | 'vestibular' | 'enem' = history.length > 0 ? 'pas' : 'vestibular';
    const [via, setVia] = useState<'pas' | 'vestibular' | 'enem'>(defaultVia);
    const [selectedCycle, setSelectedCycle] = useState('');
    const [selectedVest, setSelectedVest] = useState('');

    const currentPas =
        history.find((entry) => entry.ciclo === selectedCycle) ??
        history.find((entry) => entry.minimo != null) ??
        history[0];
    const currentVest =
        vestHistory.find((entry) => entry.edicao === selectedVest) ??
        vestHistory.find((entry) => entry.minimo != null) ??
        vestHistory[0];

    const pasSummaryText =
        data.pas_latest != null
            ? `Universal: ${formatPasScore(data.pas_latest)}${
                  vestHistory.length > 0 && data.vestibular_latest != null
                      ? ` · Vest: ${formatPasScore(data.vestibular_latest)}`
                      : data.pas_average != null && history.length > 1
                        ? ` · Média: ${formatPasScore(data.pas_average)}`
                        : ''
              }`
            : vestHistory.length > 0 && data.vestibular_latest != null
              ? `Vestibular: ${formatPasScore(data.vestibular_latest)}`
              : 'Ver histórico e cotas';

    const activeEntry = via === 'vestibular' ? currentVest : currentPas;
    const currentPdfUrl = activeEntry
        ? `${activeEntry.url}${activeEntry.pagina ? `#page=${activeEntry.pagina}` : ''}`
        : '';

    const exportRows = () =>
        via === 'vestibular'
            ? vestHistory.map((entry) => ({
                  curso: courseName,
                  processo: 'Vestibular Tradicional',
                  edicao: entry.edicao,
                  sistema_universal_min: entry.minimo ?? null,
                  sistema_universal_max: entry.maximo ?? null,
                  media_vestibular_edicoes: data.vestibular_average ?? null,
                  ingresso_conjunto_fcte: entry.ingresso_conjunto ?? false,
                  procedencia: ORIGIN_BADGE_LABELS[entry.fonte_origem ?? 'cebraspe-oficial']
              }))
            : history.map((entry) => ({
                  curso: courseName,
                  processo: 'PAS',
                  ciclo: entry.ciclo,
                  sistema_universal_min: entry.minimo ?? null,
                  sistema_universal_max: entry.maximo ?? null,
                  media_pas_ciclos: data.pas_average ?? null,
                  ingresso_conjunto_fcte: entry.ingresso_conjunto ?? false,
                  procedencia: ORIGIN_BADGE_LABELS[entry.fonte_origem ?? 'tamburetei-cache']
              }));

    const availableTabs: { id: 'pas' | 'vestibular' | 'enem'; label: string }[] = [
        ...(history.length > 0 ? [{ id: 'pas' as const, label: 'PAS' }] : []),
        ...(vestHistory.length > 0 ? [{ id: 'vestibular' as const, label: 'Vestibular' }] : []),
        ...(enemEditions.length > 0 ? [{ id: 'enem' as const, label: 'Acesso Enem' }] : [])
    ];

    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen(true)}
                className={tileClass('green')}
            >
                <TileContent
                    tone="green"
                    icon={Award}
                    title={`Notas de corte (${data.pas_cycle ?? history[0]?.ciclo ?? vestHistory[0]?.edicao})`}
                    detail={pasSummaryText}
                />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Notas de corte · Cebraspe UnB</DialogTitle>
                        <DialogDescription>
                            Menor argumento final dos selecionados nos boletins oficiais do Cebraspe
                            (PAS 3ª etapa desde 2018 e Vestibular Tradicional). Disponível sem
                            login.
                        </DialogDescription>
                    </DialogHeader>
                    {availableTabs.length > 1 && (
                        <div
                            role="tablist"
                            aria-label="Via de ingresso"
                            className="flex flex-wrap gap-1.5"
                        >
                            {availableTabs.map((tab) => {
                                const selected = via === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={selected}
                                        onClick={() => setVia(tab.id)}
                                        className={cn(
                                            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                            selected
                                                ? 'border-primary bg-primary text-primary-foreground'
                                                : 'border-border bg-card text-muted-foreground hover:bg-muted/60'
                                        )}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto overscroll-contain pr-1 text-xs">
                        {via === 'enem' ? (
                            <div className="space-y-2.5">
                                {enemEditions.map((ed) => (
                                    <div
                                        key={ed.edicao}
                                        className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-950 dark:text-amber-100"
                                    >
                                        <p className="font-semibold">
                                            Acesso Enem UnB {ed.edicao} · Sem tabela por curso
                                        </p>
                                        <p className="mt-1 leading-relaxed opacity-90">
                                            {ed.observacao ||
                                                'O boletim oficial deste processo não publica tabela determinística de notas mínimas e máximas por curso e cota. Por confiabilidade, o Followw não estima nem exibe cortes distorcidos.'}
                                        </p>
                                        {ed.url && (
                                            <a
                                                href={ed.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                referrerPolicy="no-referrer"
                                                className="mt-2 inline-flex items-center gap-1 font-medium underline underline-offset-4"
                                            >
                                                Abrir boletim oficial ({ed.edicao})
                                                <ExternalLink
                                                    className="size-3"
                                                    aria-hidden="true"
                                                />
                                            </a>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ) : activeEntry ? (
                            <>
                                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <p className="font-semibold text-primary">
                                                    {via === 'vestibular'
                                                        ? `Vestibular ${data.vestibular_edition ?? currentVest?.edicao}`
                                                        : `PAS ${data.pas_cycle ?? currentPas?.ciclo}`}{' '}
                                                    · Sistema Universal
                                                </p>
                                                <span className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-foreground">
                                                    {
                                                        ORIGIN_BADGE_LABELS[
                                                            activeEntry.fonte_origem ??
                                                                (via === 'vestibular'
                                                                    ? 'cebraspe-oficial'
                                                                    : 'tamburetei-cache')
                                                        ]
                                                    }
                                                </span>
                                            </div>
                                            {via === 'pas' &&
                                                data.pas_average != null &&
                                                history.length > 1 && (
                                                    <p className="mt-0.5 text-muted-foreground">
                                                        Média dos ciclos disponíveis:{' '}
                                                        <strong className="text-foreground tabular-nums">
                                                            {formatPasScore(data.pas_average)}
                                                        </strong>
                                                    </p>
                                                )}
                                            {via === 'vestibular' &&
                                                data.vestibular_average != null &&
                                                vestHistory.length > 1 && (
                                                    <p className="mt-0.5 text-muted-foreground">
                                                        Média das edições disponíveis:{' '}
                                                        <strong className="text-foreground tabular-nums">
                                                            {formatPasScore(
                                                                data.vestibular_average
                                                            )}
                                                        </strong>
                                                    </p>
                                                )}
                                            {activeEntry.ingresso_conjunto && (
                                                <p className="mt-0.5 text-muted-foreground">
                                                    Ingresso conjunto das Engenharias do Gama (FCTE)
                                                </p>
                                            )}
                                        </div>
                                        <strong className="text-xl font-bold text-primary tabular-nums">
                                            {via === 'vestibular'
                                                ? data.vestibular_latest != null
                                                    ? formatPasScore(data.vestibular_latest)
                                                    : 'Não disponível'
                                                : data.pas_latest != null
                                                  ? formatPasScore(data.pas_latest)
                                                  : 'Não disponível'}
                                        </strong>
                                    </div>
                                    <p className="mt-2 leading-relaxed text-muted-foreground">
                                        Argumentos negativos são válidos. “Não informado” indica que
                                        o boletim oficial do Cebraspe não registrou selecionado
                                        nessa cota (não significa nota zero).
                                    </p>
                                </div>

                                <section
                                    aria-label="Notas por modalidade de concorrência"
                                    className="space-y-2"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Modalidades e cotas
                                        </h3>
                                        <label className="flex items-center gap-1.5 text-muted-foreground">
                                            <span>
                                                {via === 'vestibular' ? 'Edição:' : 'Ciclo:'}
                                            </span>
                                            {via === 'vestibular' ? (
                                                <select
                                                    aria-label="Edição do Vestibular"
                                                    value={currentVest?.edicao ?? ''}
                                                    onChange={(event) =>
                                                        setSelectedVest(event.target.value)
                                                    }
                                                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
                                                >
                                                    {vestHistory.map((entry) => (
                                                        <option
                                                            key={entry.edicao}
                                                            value={entry.edicao}
                                                        >
                                                            {entry.edicao}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <select
                                                    aria-label="Ciclo do PAS"
                                                    value={currentPas?.ciclo ?? ''}
                                                    onChange={(event) =>
                                                        setSelectedCycle(event.target.value)
                                                    }
                                                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
                                                >
                                                    {history.map((entry) => (
                                                        <option
                                                            key={entry.ciclo}
                                                            value={entry.ciclo}
                                                        >
                                                            {entry.ciclo}
                                                        </option>
                                                    ))}
                                                </select>
                                            )}
                                        </label>
                                    </div>
                                    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                                        {(activeEntry.modalidades ?? []).map((item) => {
                                            const score = activeEntry.cotas?.[item.id];
                                            return (
                                                <li key={item.id} className="p-3">
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {item.sistema}
                                                    </p>
                                                    <p className="mt-0.5 font-semibold wrap-anywhere text-foreground">
                                                        {item.descricao}
                                                    </p>
                                                    <dl className="mt-1.5 grid grid-cols-2 gap-2">
                                                        <div>
                                                            <dt className="text-muted-foreground">
                                                                Mínimo
                                                            </dt>
                                                            <dd className="font-semibold tabular-nums">
                                                                {formatPasScore(score?.minimo)}
                                                            </dd>
                                                        </div>
                                                        <div>
                                                            <dt className="text-muted-foreground">
                                                                Máximo
                                                            </dt>
                                                            <dd className="font-semibold tabular-nums">
                                                                {formatPasScore(score?.maximo)}
                                                            </dd>
                                                        </div>
                                                    </dl>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                    {currentPdfUrl && (
                                        <a
                                            href={currentPdfUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            referrerPolicy="no-referrer"
                                            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
                                        >
                                            Boletim Cebraspe ·{' '}
                                            {via === 'vestibular'
                                                ? currentVest?.edicao
                                                : currentPas?.ciclo}{' '}
                                            (p. {activeEntry.pagina})
                                            <ExternalLink className="size-3" aria-hidden="true" />
                                        </a>
                                    )}
                                </section>

                                {via === 'vestibular' &&
                                    (currentVest?.estatisticas_prova?.length ?? 0) > 0 && (
                                        <section
                                            aria-label="Parâmetros das provas do Vestibular"
                                            className="space-y-1.5"
                                        >
                                            <h3 className="text-sm font-semibold text-foreground">
                                                Média e desvio-padrão ({currentVest?.edicao})
                                            </h3>
                                            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                                                {currentVest?.estatisticas_prova?.map((st) => (
                                                    <li
                                                        key={st.prova}
                                                        className="flex items-center justify-between gap-2 px-3 py-2 tabular-nums"
                                                    >
                                                        <span className="font-medium text-foreground">
                                                            {st.prova}
                                                        </span>
                                                        <span className="text-muted-foreground">
                                                            Média {fixed(st.media)} · DP{' '}
                                                            {fixed(st.desvio_padrao)}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </section>
                                    )}

                                <section aria-label="Histórico por edição" className="space-y-2">
                                    <h3 className="text-sm font-semibold text-foreground">
                                        {via === 'vestibular'
                                            ? `Histórico do Vestibular (${vestHistory.length} ${vestHistory.length === 1 ? 'edição' : 'edições'})`
                                            : `Histórico do PAS (${history.length} ${history.length === 1 ? 'ciclo' : 'ciclos'})`}
                                    </h3>
                                    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                                        {(via === 'vestibular' ? vestHistory : history).map(
                                            (entry) => {
                                                const key =
                                                    'edicao' in entry ? entry.edicao : entry.ciclo;
                                                const src =
                                                    entry.fonte_origem ??
                                                    (via === 'vestibular'
                                                        ? 'cebraspe-oficial'
                                                        : 'tamburetei-cache');
                                                return (
                                                    <li
                                                        key={key}
                                                        className="flex items-center justify-between gap-3 px-3 py-2"
                                                    >
                                                        <div className="min-w-0">
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <p className="font-semibold text-foreground">
                                                                    {key}
                                                                </p>
                                                                <span className="text-[10px] text-muted-foreground">
                                                                    · {ORIGIN_BADGE_LABELS[src]}
                                                                </span>
                                                            </div>
                                                            {entry.ingresso_conjunto && (
                                                                <p className="text-[11px] text-muted-foreground">
                                                                    Ingresso conjunto (FCTE)
                                                                </p>
                                                            )}
                                                        </div>
                                                        <span className="shrink-0 font-bold text-foreground tabular-nums">
                                                            {formatPasScore(entry.minimo)}
                                                        </span>
                                                    </li>
                                                );
                                            }
                                        )}
                                    </ul>
                                </section>

                                <section aria-label="Exportar notas de corte" className="space-y-2">
                                    <h3 className="text-sm font-semibold text-foreground">
                                        Dados abertos
                                    </h3>
                                    <div className="flex flex-wrap gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() =>
                                                downloadOpenData(
                                                    `followw-${via}-${slugBase}`,
                                                    exportRows(),
                                                    'csv'
                                                )
                                            }
                                        >
                                            <Download className="size-3.5" aria-hidden="true" />
                                            Exportar CSV
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() =>
                                                downloadOpenData(
                                                    `followw-${via}-${slugBase}`,
                                                    exportRows(),
                                                    'json'
                                                )
                                            }
                                        >
                                            <Download className="size-3.5" aria-hidden="true" />
                                            Exportar JSON
                                        </Button>
                                    </div>
                                </section>
                            </>
                        ) : null}
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Fechar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function CourseStatisticsDialog({
    courseId,
    courseName,
    slugBase,
    latestMetrics,
    metricsHistory,
    preliminary
}: {
    courseId: number;
    courseName: string;
    slugBase: string;
    latestMetrics: CourseYearMetrics | null;
    metricsHistory: CourseYearMetrics[];
    preliminary: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [selectedYear, setSelectedYear] = useState('');
    const sourceMode = useStatisticsSource();
    const { dpoPreliminaryEnabled, courseCompare } = useAppConfig();
    // Carrega os índices públicos das matérias do curso sob demanda (disponível sem login).
    const comparison = useQuery({
        ...comparisonQueryOptions(courseId, preliminary),
        enabled: open
    });

    const currentMetrics =
        metricsHistory.find((item) => String(item.ano) === selectedYear) ??
        latestMetrics ??
        metricsHistory[0] ??
        null;

    const resolved = comparison.data ? resolveComparisonData(comparison.data, sourceMode) : null;
    const courseRates = resolved?.comparison.course ?? null;
    const subjects = resolved?.comparison.subjects ?? [];
    const maxEnrolled = Math.max(1, ...metricsHistory.map((item) => item.matriculados ?? 0));
    const orderedYears = [...metricsHistory].toSorted((a, b) => a.ano - b.ano);

    const summaryHighlight =
        latestMetrics?.taxa_sucesso != null
            ? `Formação ${formatIndicatorPercent(latestMetrics.taxa_sucesso)}`
            : latestMetrics?.disciplinas?.taxa_aprovacao != null
              ? `Aprovação nas matérias ${formatIndicatorPercent(latestMetrics.disciplinas.taxa_aprovacao)}`
              : null;
    const summarySubtitle = latestMetrics
        ? [
              `DPO ${latestMetrics.ano}${latestMetrics.preliminar ? ' (preliminar)' : ''}: ${formatIndicatorNumber(latestMetrics.matriculados)} matriculados`,
              summaryHighlight
          ]
              .filter(Boolean)
              .join(' · ')
        : 'Ver índices públicos das matérias e evolução do curso';

    const exportRows = () => {
        const rows: Record<string, string | number | null>[] = [];
        for (const item of metricsHistory) {
            rows.push({
                tipo: 'dpo_institucional',
                curso: courseName,
                periodo_ou_codigo: String(item.ano),
                nome: courseName,
                matriculados: item.matriculados ?? null,
                ingressantes: item.ingressantes ?? null,
                concluintes: item.concluintes ?? null,
                trancados: item.trancados ?? null,
                taxa_formacao_pct: item.taxa_sucesso ?? null,
                taxa_evasao_pct: item.taxa_evasao ?? null,
                aprovacao_pct: item.disciplinas?.taxa_aprovacao ?? null,
                reprovacao_pct: item.disciplinas?.taxa_reprovacao ?? null,
                trancamento_pct: item.disciplinas?.taxa_trancamento ?? null,
                pcd: item.pcd ?? null,
                bolsas_pesquisa: item.bolsas_pesquisa ?? null,
                fonte: item.preliminar
                    ? `Anuário Estatístico do DPO/UnB (Ed. ${item.ano + 1} preliminar)`
                    : 'Anuário Estatístico do DPO/UnB'
            });
        }
        for (const subject of subjects) {
            const origin = resolved?.originByCode.get(subject.code) ?? 'followw';
            rows.push({
                tipo: 'disciplina_curso',
                curso: courseName,
                periodo_ou_codigo: subject.code,
                nome: subject.name,
                matriculados: null,
                ingressantes: null,
                concluintes: null,
                trancados: null,
                taxa_formacao_pct: null,
                taxa_evasao_pct: null,
                aprovacao_pct: subject.rates.approved,
                reprovacao_pct: subject.rates.failed,
                trancamento_pct: subject.rates.dropped,
                fonte: ORIGIN_LABELS[origin]
            });
        }
        return rows;
    };

    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen(true)}
                className={tileClass('blue')}
            >
                <TileContent
                    tone="blue"
                    icon={BarChart3}
                    title="Estatísticas do curso"
                    detail={summarySubtitle}
                />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Estatísticas e indicadores do curso</DialogTitle>
                        <DialogDescription>
                            Dados institucionais públicos (DPO/UnB) e índices agregados de aprovação
                            das matérias ({STATISTICS_SOURCE_LABELS[sourceMode]}). Disponível sem
                            login.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto overscroll-contain pr-1 text-xs">
                        {currentMetrics && (
                            <section
                                aria-label="Indicadores institucionais do curso"
                                className="space-y-2.5"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Indicadores DPO/UnB
                                        </h3>
                                        {currentMetrics.preliminar && (
                                            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                                                Prévia / Preliminar · Ed. {currentMetrics.ano + 1}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        {dpoPreliminaryEnabled && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    saveDpoPreliminaryMode(
                                                        preliminary ? 'fechados' : 'incluir'
                                                    )
                                                }
                                                className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                                            >
                                                {preliminary
                                                    ? 'Ocultar prévia (só fechados)'
                                                    : 'Incluir prévia preliminar'}
                                            </button>
                                        )}
                                        {metricsHistory.length > 1 && (
                                            <label className="flex items-center gap-1.5 text-muted-foreground">
                                                <span>Ano:</span>
                                                <select
                                                    aria-label="Ano dos indicadores institucionais"
                                                    value={String(currentMetrics.ano)}
                                                    onChange={(event) =>
                                                        setSelectedYear(event.target.value)
                                                    }
                                                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
                                                >
                                                    {metricsHistory.map((item) => (
                                                        <option
                                                            key={item.ano}
                                                            value={String(item.ano)}
                                                        >
                                                            {item.ano}
                                                            {item.preliminar ? ' (prelim.)' : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        )}
                                    </div>
                                </div>
                                {currentMetrics.preliminar && (
                                    <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-950 dark:text-amber-100">
                                        <Info
                                            className="mt-0.5 size-3.5 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <span>
                                            Dados em caráter de <strong>Prévia / Preliminar</strong>
                                            : o 2º semestre ainda pode mudar até a consolidação
                                            final pelo DPO e a evasão anual herda o último ano
                                            fechado.
                                        </span>
                                    </p>
                                )}
                                <dl className="grid grid-cols-2 gap-2">
                                    <MetricTile
                                        label="Matriculados"
                                        value={formatIndicatorNumber(currentMetrics.matriculados)}
                                    />
                                    <MetricTile
                                        label="Ingressantes"
                                        value={formatIndicatorNumber(currentMetrics.ingressantes)}
                                    />
                                    <MetricTile
                                        label="Concluintes"
                                        value={formatIndicatorNumber(currentMetrics.concluintes)}
                                    />
                                    <MetricTile
                                        label="Trancados"
                                        value={formatIndicatorNumber(currentMetrics.trancados)}
                                    />
                                    <MetricTile
                                        label="Formados por 100 ingressantes"
                                        value={formatIndicatorPercent(
                                            currentMetrics.taxa_sucesso ??
                                                currentMetrics.taxa_sucesso_area
                                        )}
                                        tone="text-primary"
                                    />
                                    <MetricTile
                                        label="Taxa de evasão"
                                        value={formatIndicatorPercent(currentMetrics.taxa_evasao)}
                                        tone="text-destructive"
                                    />
                                </dl>
                                {(currentMetrics.disciplinas ||
                                    currentMetrics.ingresso_vias_area ||
                                    currentMetrics.ingresso_vias ||
                                    currentMetrics.inclusao ||
                                    currentMetrics.pcd != null ||
                                    currentMetrics.bolsas_pesquisa != null) && (
                                    <CourseExtraCards metrics={currentMetrics} />
                                )}
                                {orderedYears.length > 1 && (
                                    <div className="space-y-1.5 rounded-xl border border-border bg-card p-3">
                                        <p className="font-semibold text-foreground">
                                            Evolução anual (matriculados e evasão)
                                        </p>
                                        <ul className="space-y-1.5">
                                            {orderedYears.map((item) => {
                                                const widthPct = Math.max(
                                                    4,
                                                    Math.round(
                                                        ((item.matriculados ?? 0) / maxEnrolled) *
                                                            100
                                                    )
                                                );
                                                return (
                                                    <li key={item.ano} className="space-y-0.5">
                                                        <div className="flex items-center justify-between gap-2 tabular-nums">
                                                            <span className="font-medium text-foreground">
                                                                {item.ano}
                                                            </span>
                                                            <span className="text-muted-foreground">
                                                                {formatIndicatorNumber(
                                                                    item.matriculados
                                                                )}{' '}
                                                                matr. ·{' '}
                                                                {formatIndicatorNumber(
                                                                    item.concluintes
                                                                )}{' '}
                                                                concl. · evasão{' '}
                                                                {formatIndicatorPercent(
                                                                    item.taxa_evasao
                                                                )}
                                                            </span>
                                                        </div>
                                                        <div
                                                            className="h-1.5 overflow-hidden rounded-full bg-muted"
                                                            aria-hidden="true"
                                                        >
                                                            <div
                                                                className="h-full rounded-full bg-info"
                                                                style={{ width: `${widthPct}%` }}
                                                            />
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}
                            </section>
                        )}

                        <section aria-label="Índices públicos das matérias" className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-semibold text-foreground">
                                    Aprovação e reprovação das matérias
                                </h3>
                                <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                    {STATISTICS_SOURCE_LABELS[sourceMode]}
                                </span>
                            </div>
                            {comparison.isPending ? (
                                <p className="text-muted-foreground">
                                    Carregando índices do curso…
                                </p>
                            ) : comparison.isError ? (
                                <p className="text-muted-foreground">
                                    Índices das matérias temporariamente indisponíveis.
                                </p>
                            ) : (
                                <>
                                    {courseRates && (
                                        <dl className="grid grid-cols-2 gap-2">
                                            <MetricTile
                                                label="Aprovação média"
                                                value={formatIndicatorPercent(courseRates.approved)}
                                                tone="text-primary"
                                            />
                                            <MetricTile
                                                label="Reprovação média"
                                                value={formatIndicatorPercent(courseRates.failed)}
                                                tone="text-destructive"
                                            />
                                        </dl>
                                    )}
                                    {subjects.length > 0 ? (
                                        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                                            {subjects.slice(0, 8).map((subject) => (
                                                <li
                                                    key={subject.code}
                                                    className="space-y-1 px-3 py-2"
                                                >
                                                    <div className="flex items-baseline gap-2">
                                                        <span className="font-semibold text-primary">
                                                            {subject.code}
                                                        </span>
                                                        <span className="min-w-0 flex-1 truncate text-foreground">
                                                            {subject.name}
                                                        </span>
                                                        <span className="shrink-0 font-semibold text-destructive tabular-nums">
                                                            {formatIndicatorPercent(
                                                                subject.rates.failed
                                                            )}{' '}
                                                            reprov.
                                                        </span>
                                                    </div>
                                                    <div
                                                        className="h-1.5 overflow-hidden rounded-full bg-muted"
                                                        aria-hidden="true"
                                                    >
                                                        <div
                                                            className="h-full rounded-full bg-destructive/75"
                                                            style={{
                                                                width: `${Math.min(100, subject.rates.failed)}%`
                                                            }}
                                                        />
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="rounded-xl border border-border p-3 text-muted-foreground">
                                            Ainda não há índices de matérias disponíveis nesta fonte
                                            para este curso.
                                        </p>
                                    )}
                                </>
                            )}
                        </section>

                        <section aria-label="Exportar estatísticas do curso" className="space-y-2">
                            <h3 className="text-sm font-semibold text-foreground">Dados abertos</h3>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        downloadOpenData(
                                            `followw-curso-estatisticas-${slugBase}`,
                                            exportRows(),
                                            'csv'
                                        )
                                    }
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    Exportar CSV
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        downloadOpenData(
                                            `followw-curso-estatisticas-${slugBase}`,
                                            exportRows(),
                                            'json'
                                        )
                                    }
                                >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    Exportar JSON
                                </Button>
                            </div>
                        </section>

                        <p className="text-[11px] text-muted-foreground">
                            Fontes: Anuário Estatístico do DPO/UnB (ligação direta, com apoio
                            histórico do{' '}
                            <a
                                href="https://github.com/unb-mds/2026-02-TambureteiUnB"
                                target="_blank"
                                rel="noopener noreferrer"
                                referrerPolicy="no-referrer"
                                className="text-primary underline underline-offset-4"
                            >
                                Tamburetei UnB
                            </a>
                            ) e turmas compartilhadas anonimamente no Followw.
                        </p>
                    </div>
                    <DialogFooter className="flex-wrap gap-2">
                        {courseCompare && (
                            <Link
                                to="/comparar-cursos"
                                search={{ cursoA: courseId }}
                                onClick={() => setOpen(false)}
                                className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted"
                            >
                                Comparar com outro curso
                            </Link>
                        )}
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Fechar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function CourseExtraCards({ metrics }: { metrics: CourseYearMetrics }) {
    const admission = metrics.ingresso_vias_area ?? metrics.ingresso_vias;
    const fromArea = metrics.ingresso_vias_area != null && Boolean(metrics.area);
    return (
        <div className="space-y-2">
            {metrics.disciplinas && (
                <div className="rounded-xl border border-border bg-card p-3">
                    <p className="mb-1.5 font-semibold text-foreground">
                        Rendimento oficial nas disciplinas ({metrics.ano})
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground tabular-nums">
                        <span>
                            Matrículas:{' '}
                            <strong className="text-foreground">
                                {formatIndicatorNumber(metrics.disciplinas.matriculas)}
                            </strong>
                        </span>
                        <span>
                            Aprovação:{' '}
                            <strong className="text-primary">
                                {formatIndicatorPercent(metrics.disciplinas.taxa_aprovacao)}
                            </strong>
                        </span>
                        {metrics.disciplinas.taxa_reprovacao != null && (
                            <span>
                                Reprovação:{' '}
                                <strong className="text-destructive">
                                    {formatIndicatorPercent(metrics.disciplinas.taxa_reprovacao)}
                                </strong>
                            </span>
                        )}
                        {metrics.disciplinas.taxa_trancamento != null && (
                            <span>
                                Trancamentos:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorPercent(metrics.disciplinas.taxa_trancamento)}
                                </strong>
                            </span>
                        )}
                    </div>
                </div>
            )}
            {admission && (admission.total ?? 0) > 0 && (
                <div className="rounded-xl border border-border bg-card p-3">
                    <p className="mb-1.5 font-semibold text-foreground">
                        Vias de ingresso ({metrics.ano}
                        {fromArea ? ` · área ${metrics.area}` : ''})
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 text-muted-foreground tabular-nums sm:grid-cols-4">
                        <span>Vestibular: {formatIndicatorNumber(admission.vestibular)}</span>
                        <span>PAS: {formatIndicatorNumber(admission.pas)}</span>
                        <span>ENEM: {formatIndicatorNumber(admission.enem)}</span>
                        <span>Outras: {formatIndicatorNumber(admission.outras)}</span>
                    </div>
                </div>
            )}
            {(metrics.inclusao || metrics.pcd != null || metrics.bolsas_pesquisa != null) && (
                <div className="rounded-xl border border-border bg-card p-3">
                    <p className="mb-1.5 font-semibold text-foreground">
                        Inclusão, PcD e pesquisa ({metrics.ano})
                    </p>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground tabular-nums">
                        {metrics.inclusao && (
                            <span>
                                Registros em cotas:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorNumber(metrics.inclusao.total)}
                                </strong>{' '}
                                (Esc. pública:{' '}
                                {formatIndicatorNumber(metrics.inclusao.escola_publica)}, PPI:{' '}
                                {formatIndicatorNumber(metrics.inclusao.ppi)})
                            </span>
                        )}
                        {metrics.pcd != null && (
                            <span>
                                Estudantes PcD:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorNumber(metrics.pcd)}
                                </strong>
                            </span>
                        )}
                        {metrics.bolsas_pesquisa != null && (
                            <span>
                                Bolsas de pesquisa:{' '}
                                <strong className="text-foreground">
                                    {formatIndicatorNumber(metrics.bolsas_pesquisa)}
                                </strong>
                            </span>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function MetricTile({ label, value, tone }: { label: string; value: string; tone?: string }) {
    return (
        <div className="rounded-xl border border-border bg-card p-2.5">
            <dt className="text-[11px] text-muted-foreground">{label}</dt>
            <dd
                className={cn(
                    'mt-0.5 text-base font-bold tabular-nums',
                    value === '—' ? 'text-foreground' : (tone ?? 'text-foreground')
                )}
            >
                {value}
            </dd>
        </div>
    );
}
