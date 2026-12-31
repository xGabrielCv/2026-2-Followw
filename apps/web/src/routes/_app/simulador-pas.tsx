import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import {
    AlertTriangle,
    Award,
    BookOpenCheck,
    Calculator,
    CheckCircle2,
    Compass,
    ExternalLink,
    FileSpreadsheet,
    ListChecks,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    Target,
    Trash2
} from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';

import { CourseSelector } from '#/components/courses/CourseSelector';
import { ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { HelpHint } from '#/components/HelpHint';
import { LoadingText } from '#/components/LoadingText';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent } from '#/components/ui/chart';
import { Input } from '#/components/ui/input';
import { courseCampusLabel } from '#/lib/course-search';
import { fixed } from '#/lib/decimal';
import { PAS_HELP_TOPICS } from '#/lib/help-topics';
import { STORAGE_KEYS, localStorageRepository } from '#/lib/local-storage';
import {
    DEFAULT_PART1_ITEMS,
    DEFAULT_PART2_ITEMS,
    PAS_LANGUAGES,
    PAS_STAGE_WEIGHTS,
    calculatePasTotal,
    computeEssayNote,
    computeItemsScore,
    manualX,
    fieldIssue,
    minimumEssay,
    parseDecimal,
    resolvePart1Stats,
    roundHalfUp,
    solveTargetScenarios,
    type PasLanguage,
    type PasPartItemsInput,
    type PasStageInputMode,
    type PasStageNumber,
    type PasStageState,
    type PasStageStatus
} from '#/lib/pas-calculator';
import { lowestPasCutoff, PAS_QUOTA_CHOICES, pasQuotaLabel } from '#/lib/pas-quotas';
import { cn } from '#/lib/shadcn';
import { useAppConfig } from '#/queries/app-config';
import { allCoursesCatalogQueryOptions } from '#/queries/courses';
import {
    courseIndicatorsQueryOptions,
    coursesIndicatorsSummaryQueryOptions,
    formatIndicatorNumber,
    formatPasScore,
    pasParametersQueryOptions,
    type PasProgramParameters
} from '#/queries/indicators';

export const Route = createFileRoute('/_app/simulador-pas')({
    head: () => ({ meta: [{ title: 'Simulador de nota do PAS | Followw' }] }),
    staticData: {
        wide: true,
        header: () => <BackHeader to="/mais" title="Simulador de nota do PAS" />
    },
    errorComponent: ErrorState,
    component: PasSimulatorPage
});

type MainTab = 'argumentos' | 'boletim' | 'questoes' | 'meta';

interface PasSimulatorDraft {
    version: 2;
    tab: MainTab;
    defaultSubprograma: string;
    defaultLanguage: PasLanguage;
    stages: [PasStageState, PasStageState, PasStageState];
    activeQuestionStage: PasStageNumber;
    targetCourseId: number | null;
    targetQuotaId: string;
    targetCycleMode: string;
    customTargetAf: string;
}

function parseStageStatus(v: string): PasStageStatus {
    if (v === 'nao_realizada' || v === 'hipotetico') return v;
    return 'realizada';
}

function parseStageMode(v: string): PasStageInputMode {
    if (v === 'boletim' || v === 'questoes') return v;
    return 'argumento';
}

function parseLanguage(v: string): PasLanguage {
    if (v === 'espanhol' || v === 'frances') return v;
    return 'ingles';
}

function toStageIndex(n: PasStageNumber): 0 | 1 | 2 {
    if (n === 2) return 1;
    if (n === 3) return 2;
    return 0;
}

function toStageTuple(
    items: [PasStageState, PasStageState, PasStageState],
    mapper: (stage: PasStageState, idx: 0 | 1 | 2) => PasStageState
): [PasStageState, PasStageState, PasStageState] {
    return [mapper(items[0], 0), mapper(items[1], 1), mapper(items[2], 2)];
}

function isRecord(val: unknown): val is Record<string, unknown> {
    return Boolean(val && typeof val === 'object');
}

function parsePartStats(val: unknown): { media: number; desvio_padrao: number } | undefined {
    if (!isRecord(val)) return undefined;
    if (typeof val.media !== 'number' || typeof val.desvio_padrao !== 'number') return undefined;
    return { media: val.media, desvio_padrao: val.desvio_padrao };
}

function parsePasParamsList(rawList: unknown): PasProgramParameters[] {
    if (!Array.isArray(rawList)) return [];
    const out: PasProgramParameters[] = [];
    for (const item of rawList) {
        if (!isRecord(item) || typeof item.ciclo !== 'string') continue;
        const rawEtapas = isRecord(item.etapas) ? item.etapas : {};
        const etapas: PasProgramParameters['etapas'] = {};
        for (const [k, st] of Object.entries(rawEtapas)) {
            if (!isRecord(st)) continue;
            etapas[k] = {
                parte1_geral: parsePartStats(st.parte1_geral),
                ingles: parsePartStats(st.ingles),
                espanhol: parsePartStats(st.espanhol),
                frances: parsePartStats(st.frances),
                parte2: parsePartStats(st.parte2),
                redacao: parsePartStats(st.redacao)
            };
        }
        out.push({
            ciclo: item.ciclo,
            fonte_parametros:
                typeof item.fonte_parametros === 'string' ? item.fonte_parametros : undefined,
            url: typeof item.url === 'string' ? item.url : undefined,
            linguagem_agrupada:
                typeof item.linguagem_agrupada === 'boolean' ? item.linguagem_agrupada : undefined,
            n_candidatos: typeof item.n_candidatos === 'number' ? item.n_candidatos : undefined,
            etapas
        });
    }
    return out;
}

function LabeledNumberInput({
    label,
    help,
    className,
    inputClassName,
    signed,
    ...inputProps
}: {
    label: string;
    help?: ReactNode;
    className?: string;
    inputClassName?: string;
    signed?: boolean;
} & React.ComponentProps<typeof Input>) {
    const id = useId();
    const decimal = inputProps.inputMode === 'decimal' || inputProps.step !== undefined;
    const example =
        typeof inputProps.placeholder === 'string' && inputProps.placeholder
            ? inputProps.placeholder.replace(/^Ex\.:\s*/, '')
            : decimal
              ? '7,5'
              : '10';
    const maxValue = inputProps.max === undefined ? undefined : Number(inputProps.max);
    const issue =
        inputProps.disabled || inputProps.readOnly
            ? null
            : fieldIssue(
                  inputProps.value,
                  decimal ? 'decimal' : 'integer',
                  example,
                  Number.isFinite(maxValue) ? maxValue : undefined,
                  signed
              );
    return (
        <div className={cn('flex flex-col gap-1', className)}>
            <div className="flex items-center gap-1">
                <label htmlFor={id} className="text-muted-foreground">
                    {label}
                </label>
                {help}
            </div>
            <Input
                id={id}
                {...inputProps}
                type={inputProps.type === 'number' ? 'text' : inputProps.type}
                inputMode={inputProps.inputMode ?? (decimal ? 'decimal' : 'numeric')}
                placeholder={inputProps.placeholder ?? `Ex.: ${example}`}
                aria-invalid={issue ? true : undefined}
                aria-describedby={issue ? `${id}-issue` : undefined}
                className={cn(
                    inputClassName,
                    issue &&
                        'border-warning bg-warning/5 focus-visible:border-warning focus-visible:ring-warning/30 aria-invalid:border-warning aria-invalid:ring-warning/30 aria-invalid:focus-visible:ring-warning/40'
                )}
            />
            {issue && (
                <p id={`${id}-issue`} className="text-[11px] leading-snug text-warning">
                    {issue}
                </p>
            )}
        </div>
    );
}

function createDefaultStage(stage: PasStageNumber, subprograma: string): PasStageState {
    const emptyItems = Object.fromEntries(Object.keys(DEFAULT_PART1_ITEMS).map((key) => [key, '']));
    return {
        stage,
        status: 'realizada',
        mode: 'argumento',
        absent: false,
        apInput: '',
        subprograma,
        language: 'ingles',
        ebp1Input: '',
        ebp2Input: '',
        nrInput: '',
        part1Items: { ...DEFAULT_PART1_ITEMS, ...emptyItems },
        part2Items: { ...DEFAULT_PART2_ITEMS, ...emptyItems },
        essayMode: 'direta',
        essayHelper: { nc: '', ne: '', tl: '' }
    };
}

function createDefaultDraft(defaultSub = '2023–2025'): PasSimulatorDraft {
    return {
        version: 2,
        tab: 'argumentos',
        defaultSubprograma: defaultSub,
        defaultLanguage: 'ingles',
        stages: [
            createDefaultStage(1, defaultSub),
            createDefaultStage(2, defaultSub),
            createDefaultStage(3, defaultSub)
        ],
        activeQuestionStage: 1,
        targetCourseId: null,
        targetQuotaId: 'universal',
        targetCycleMode: 'latest',
        customTargetAf: ''
    };
}

function readDraft(): PasSimulatorDraft {
    const raw = localStorageRepository.get<Partial<PasSimulatorDraft> & Record<string, unknown>>(
        STORAGE_KEYS.PAS_SIMULATOR
    );
    const fallback = createDefaultDraft();
    if (!raw || typeof raw !== 'object') return fallback;

    // Migra rascunho v1 antigo caso exista sem descartar escolhas do usuário
    if (raw.version !== 2) {
        const next = createDefaultDraft();
        if (typeof raw.ap1 === 'string') next.stages[0].apInput = raw.ap1;
        if (typeof raw.ap2 === 'string') next.stages[1].apInput = raw.ap2;
        if (typeof raw.ap3 === 'string') next.stages[2].apInput = raw.ap3;
        if (typeof raw.courseId === 'number') next.targetCourseId = raw.courseId;
        if (typeof raw.quotaId === 'string') next.targetQuotaId = raw.quotaId;
        return next;
    }

    const stages: [PasStageState, PasStageState, PasStageState] =
        Array.isArray(raw.stages) && raw.stages.length === 3
            ? [0, 1, 2].reduce<[PasStageState, PasStageState, PasStageState]>(
                  (acc, idx) => {
                      const rawStage = raw.stages?.[idx];
                      acc[idx] = {
                          ...fallback.stages[idx],
                          ...(isRecord(rawStage) ? rawStage : {}),
                          part1Items: {
                              ...DEFAULT_PART1_ITEMS,
                              ...(isRecord(rawStage) && isRecord(rawStage.part1Items)
                                  ? rawStage.part1Items
                                  : {})
                          },
                          part2Items: {
                              ...DEFAULT_PART2_ITEMS,
                              ...(isRecord(rawStage) && isRecord(rawStage.part2Items)
                                  ? rawStage.part2Items
                                  : {})
                          },
                          essayHelper: {
                              ...fallback.stages[idx].essayHelper,
                              ...(isRecord(rawStage) && isRecord(rawStage.essayHelper)
                                  ? rawStage.essayHelper
                                  : {})
                          }
                      };
                      return acc;
                  },
                  [{ ...fallback.stages[0] }, { ...fallback.stages[1] }, { ...fallback.stages[2] }]
              )
            : fallback.stages;

    return {
        ...fallback,
        ...raw,
        version: 2,
        stages
    };
}

function formatCutoffNumber(raw: string | number | null | undefined): number | null {
    if (raw == null) return null;
    const n = typeof raw === 'number' ? raw : Number(raw.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

const CHART_CONFIG = {
    corte: { label: 'Nota de corte mínima', color: 'var(--info)' },
    maximo: { label: 'Nota máxima aprovada', color: 'var(--muted-foreground)' }
};

function PasSimulatorPage() {
    const hydrated = useHydrated();
    return hydrated ? <PasSimulatorContent /> : <LoadingText>Carregando simulador…</LoadingText>;
}

function PasSimulatorContent() {
    const { pasSimulator } = useAppConfig();
    const [draft, setDraft] = useState<PasSimulatorDraft>(() => readDraft());
    const [showParamsRef, setShowParamsRef] = useState(false);
    const [reachableCampus, setReachableCampus] = useState('todos');
    const [reachableQuota, setReachableQuota] = useState<string | null>(null);
    const [reachableShift, setReachableShift] = useState('todos');
    const [reachableDegree, setReachableDegree] = useState('todos');
    const [reachableOnlyVacancies, setReachableOnlyVacancies] = useState(false);
    const [showAllReachable, setShowAllReachable] = useState(false);

    const coursesQuery = useQuery(allCoursesCatalogQueryOptions);
    const indicatorsCatalogQuery = useQuery(coursesIndicatorsSummaryQueryOptions);
    const pasParamsQuery = useQuery(pasParametersQueryOptions);
    const selectedIndicatorsQuery = useQuery({
        ...courseIndicatorsQueryOptions(draft.targetCourseId ?? 0),
        enabled: Boolean(draft.targetCourseId && draft.targetCourseId > 0)
    });

    const paramsList = useMemo(
        () => parsePasParamsList(pasParamsQuery.data?.pas_parameters),
        [pasParamsQuery.data]
    );
    const paramsByCycle = useMemo(() => {
        const m = new Map<string, PasProgramParameters>();
        for (const p of paramsList) {
            if (p?.ciclo) m.set(p.ciclo, p);
        }
        return m;
    }, [paramsList]);

    const availableSubprogramas = useMemo(() => {
        const list = paramsList.map((p) => p.ciclo).filter(Boolean);
        return list.length > 0 ? list : ['2023–2025'];
    }, [paramsList]);

    const updateDraft = (updater: (prev: PasSimulatorDraft) => PasSimulatorDraft) => {
        setDraft((prev) => {
            const next = updater(prev);
            localStorageRepository.set(STORAGE_KEYS.PAS_SIMULATOR, next);
            return next;
        });
    };

    const updateStage = (idx: 0 | 1 | 2, patch: Partial<PasStageState>) => {
        updateDraft((prev) => ({
            ...prev,
            stages: toStageTuple(prev.stages, (s, i) => (i === idx ? { ...s, ...patch } : s))
        }));
    };

    const switchMainTab = (tab: MainTab) => updateDraft((prev) => ({ ...prev, tab }));

    const total = useMemo(
        () => calculatePasTotal(draft.stages, paramsByCycle),
        [draft.stages, paramsByCycle]
    );

    const courses = useMemo(() => coursesQuery.data ?? [], [coursesQuery.data]);
    const indicatorsMap = useMemo(
        () => indicatorsCatalogQuery.data?.courses ?? {},
        [indicatorsCatalogQuery.data]
    );
    const selectedCourse = useMemo(
        () => courses.find((c) => c.id === draft.targetCourseId) ?? null,
        [courses, draft.targetCourseId]
    );

    const courseDetail = selectedIndicatorsQuery.data;
    const pasHistory = useMemo(() => courseDetail?.pas_history ?? [], [courseDetail]);

    const quotaCutoffs = useMemo(() => {
        return pasHistory
            .map((entry) => {
                const rawScore =
                    draft.targetQuotaId === 'universal'
                        ? entry.minimo
                        : entry.cotas?.[draft.targetQuotaId]?.minimo;
                const maxScore =
                    draft.targetQuotaId === 'universal'
                        ? entry.maximo
                        : entry.cotas?.[draft.targetQuotaId]?.maximo;
                return {
                    ciclo: entry.ciclo,
                    minimo: formatCutoffNumber(rawScore),
                    maximo: formatCutoffNumber(maxScore),
                    observacao:
                        draft.targetQuotaId === 'universal'
                            ? entry.observacao
                            : entry.cotas?.[draft.targetQuotaId]?.observacao,
                    vagas_ofertadas: entry.vagas_ofertadas,
                    selecionados: entry.selecionados,
                    vagas_nao_preenchidas: entry.vagas_nao_preenchidas,
                    demanda_total: entry.demanda_total,
                    fonte_origem: entry.fonte_origem,
                    url: entry.url
                };
            })
            .filter((row) => row.ciclo);
    }, [pasHistory, draft.targetQuotaId]);

    const selectedTargetCutoff = useMemo(() => {
        if (draft.targetCycleMode === 'custom') {
            return { value: parseDecimal(draft.customTargetAf), label: 'Meta personalizada' };
        }
        const valid = quotaCutoffs.filter((r) => r.minimo !== null);
        if (valid.length === 0)
            return { value: null, label: 'Sem corte histórico na cota selecionada' };
        if (draft.targetCycleMode === 'average') {
            const avg = valid.reduce((acc, r) => acc + (r.minimo ?? 0), 0) / valid.length;
            return {
                value: roundHalfUp(avg, 3),
                label: `Média dos últimos ${valid.length} ciclos (${quotaCutoffs[0]?.ciclo ? 'atual ' + quotaCutoffs[0].ciclo : ''})`
            };
        }
        if (draft.targetCycleMode === 'latest') {
            return { value: valid[0].minimo, label: `Último corte oficial (${valid[0].ciclo})` };
        }
        const match = valid.find((r) => r.ciclo === draft.targetCycleMode);
        if (match) return { value: match.minimo, label: `Ciclo ${match.ciclo}` };
        return { value: valid[0].minimo, label: `Último corte oficial (${valid[0].ciclo})` };
    }, [draft.targetCycleMode, draft.customTargetAf, quotaCutoffs]);

    const itemX = total.stages.findLast((stage) => stage.x !== null)?.x ?? null;
    const targetSolver = useMemo(() => {
        if (selectedTargetCutoff.value === null) return null;
        const refProgram =
            paramsByCycle.get(draft.defaultSubprograma) ??
            paramsByCycle.get(availableSubprogramas[0]);
        return solveTargetScenarios(
            total.stages,
            selectedTargetCutoff.value,
            refProgram,
            draft.defaultLanguage,
            itemX
        );
    }, [
        selectedTargetCutoff.value,
        total.stages,
        paramsByCycle,
        draft.defaultSubprograma,
        availableSubprogramas,
        draft.defaultLanguage,
        itemX
    ]);

    const essayFloor = minimumEssay(total.stages);

    const activeReachableQuota = reachableQuota ?? draft.targetQuotaId;
    const reachableCourses = useMemo(() => {
        if (total.af === null || total.eliminated) return [];
        const list = courses
            .map((course) => {
                const summary = indicatorsMap[String(course.id)];
                const lowest = lowestPasCutoff(summary, activeReachableQuota);
                if (!lowest) return null;
                const { cutoff } = lowest;
                const margin = roundHalfUp(total.af! - cutoff, 3);
                if (margin < 0) return null;
                return {
                    course,
                    cutoff,
                    cycle: lowest.cycle ?? 'Último ciclo',
                    system: lowest.quota,
                    margin,
                    campus: courseCampusLabel(course),
                    vacancies: summary?.vagas_nao_preenchidas_pas ?? 0
                };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
            .filter((x) => reachableCampus === 'todos' || x.campus === reachableCampus)
            .filter((x) => reachableShift === 'todos' || x.course.shift === reachableShift)
            .filter((x) => reachableDegree === 'todos' || x.course.degree === reachableDegree)
            .filter((x) => !reachableOnlyVacancies || x.vacancies > 0)
            .toSorted((a, b) => a.margin - b.margin);
        return list;
    }, [
        total.af,
        total.eliminated,
        courses,
        indicatorsMap,
        reachableCampus,
        activeReachableQuota,
        reachableShift,
        reachableDegree,
        reachableOnlyVacancies
    ]);
    const reachableShifts = useMemo(
        () =>
            [
                ...new Set(courses.map((c) => c.shift).filter((v): v is string => Boolean(v)))
            ].toSorted(),
        [courses]
    );
    const reachableDegrees = useMemo(
        () => [...new Set(courses.map((c) => c.degree).filter(Boolean))].toSorted(),
        [courses]
    );

    if (!pasSimulator) {
        return (
            <p className="text-sm text-muted-foreground">
                O simulador de notas do PAS está desativado pela administração no momento.
            </p>
        );
    }

    const activeQIdx = toStageIndex(draft.activeQuestionStage);
    const activeQStage = draft.stages[activeQIdx];
    const activeQResult = total.stages[activeQIdx];
    const activeProgram = paramsByCycle.get(activeQStage.subprograma);

    return (
        <div className="flex flex-col gap-4 pb-24">
            {/* Banner de privacidade e transparência */}
            <Card className="flex flex-col gap-2 bg-primary/[0.04] p-3.5 text-xs ring-primary/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                    <ShieldCheck
                        className="mt-0.5 size-4 shrink-0 text-primary"
                        aria-hidden="true"
                    />
                    <div className="space-y-1 text-muted-foreground">
                        <p>
                            <strong className="text-foreground">
                                Notas salvas neste aparelho.
                            </strong>{' '}
                            Os cálculos usam as fórmulas oficiais do PAS da UnB.
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
                            <a
                                href="https://pas.unb.br/calculo-da-nota"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                                Regras oficiais do cálculo
                                <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                            <a
                                href="https://pas.unb.br/prova"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                            >
                                Estrutura da prova e itens
                                <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                        </div>
                    </div>
                </div>
                <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                        if (!window.confirm('Apagar as notas preenchidas neste simulador?')) return;
                        localStorageRepository.remove(STORAGE_KEYS.PAS_SIMULATOR);
                        setDraft(createDefaultDraft());
                    }}
                    className="shrink-0 self-start sm:self-center"
                >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Apagar dados locais
                </Button>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                    role="tablist"
                    aria-label="Modos de cálculo do Simulador PAS"
                    className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap"
                >
                    {(
                        [
                            ['argumentos', '1. Argumentos (AP)', Calculator],
                            ['boletim', '2. Boletim oficial', FileSpreadsheet],
                            ['questoes', '3. Por questões', ListChecks],
                            ['meta', '4. Quanto preciso tirar?', Target]
                        ] as const
                    ).map(([id, label, Icon]) => (
                        <Button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={draft.tab === id}
                            size="sm"
                            variant={draft.tab === id ? 'default' : 'outline'}
                            onClick={() => switchMainTab(id)}
                            className="h-auto min-h-11 justify-start whitespace-normal sm:justify-center"
                        >
                            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="text-left">{label}</span>
                        </Button>
                    ))}
                </div>
                <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                        updateDraft((prev) => ({
                            ...prev,
                            stages: toStageTuple(prev.stages, (stage) => ({
                                ...createDefaultStage(stage.stage, stage.subprograma),
                                language: stage.language,
                                status: stage.status
                            }))
                        }))
                    }
                >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    Limpar notas das etapas
                </Button>
            </div>
            <p className="text-xs text-muted-foreground">
                Cada etapa mantém os dados e a fonte selecionada ao trocar de aba. Você pode
                combinar Argumentos, Boletim e Questões na mesma simulação.
            </p>

            {/* Navegação dos 4 modos */}
            {draft.tab !== 'meta' && (
                <fieldset className="flex flex-wrap items-center gap-2">
                    <legend className="mb-2 text-sm font-medium">Etapa a preencher</legend>
                    {([1, 2, 3] as const).map((stage) => (
                        <Button
                            key={stage}
                            type="button"
                            className="min-h-10"
                            variant={draft.activeQuestionStage === stage ? 'default' : 'outline'}
                            aria-pressed={draft.activeQuestionStage === stage}
                            onClick={() =>
                                updateDraft((prev) => ({
                                    ...prev,
                                    activeQuestionStage: stage
                                }))
                            }
                        >
                            PAS {stage}
                        </Button>
                    ))}
                </fieldset>
            )}

            {/* No computador, o formulário fica à esquerda e o resultado acompanha a rolagem à direita */}
            <div className="grid gap-4 desk:grid-cols-[minmax(0,1fr)_23rem] desk:items-start">
                <div className="flex min-w-0 flex-col gap-4">
                    {/* MODO 1: ARGUMENTOS PADRONIZADOS */}
                    {draft.tab === 'argumentos' && (
                        <Card className="flex flex-col gap-3 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    <h2 className="text-sm font-semibold text-foreground">
                                        Modo 1 — Argumentos padronizados (AP1, AP2 e AP3)
                                    </h2>
                                    <HelpHint topic={PAS_HELP_TOPICS.ap1_ap2_ap3} compact />
                                </div>
                                <span className="text-[11px] text-muted-foreground">
                                    Permite combinar etapas com Boletim ou Questões
                                </span>
                            </div>

                            <div className="min-w-0">
                                {[activeQIdx].map((idx) => {
                                    const st = draft.stages[idx];
                                    const res = total.stages[idx];
                                    return (
                                        <div
                                            key={st.stage}
                                            className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-semibold text-foreground">
                                                    {st.stage}ª Etapa (peso{' '}
                                                    {PAS_STAGE_WEIGHTS[st.stage]})
                                                </span>
                                                {st.stage === 1 && (
                                                    <HelpHint
                                                        topic={PAS_HELP_TOPICS.etapa1_clamping}
                                                        compact
                                                    />
                                                )}
                                            </div>

                                            <label className="flex flex-col gap-1 text-[11px]">
                                                <span className="text-muted-foreground">
                                                    Situação da etapa
                                                </span>
                                                <select
                                                    aria-label={`Situação da etapa PAS ${st.stage}`}
                                                    value={st.absent ? 'faltou' : st.status}
                                                    onChange={(e) => {
                                                        const v = e.target.value;
                                                        if (v === 'faltou') {
                                                            updateStage(idx, { absent: true });
                                                        } else {
                                                            updateStage(idx, {
                                                                absent: false,
                                                                status: parseStageStatus(v)
                                                            });
                                                        }
                                                    }}
                                                    className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                                                >
                                                    <option value="realizada">Já realizada</option>
                                                    <option value="hipotetico">Hipotética</option>
                                                    <option value="nao_realizada">
                                                        Não realizada
                                                    </option>
                                                    <option value="faltou">Faltou</option>
                                                </select>
                                            </label>

                                            {!st.absent && st.status !== 'nao_realizada' && (
                                                <>
                                                    <label className="flex flex-col gap-1 text-[11px]">
                                                        <span className="text-muted-foreground">
                                                            Fonte desta etapa
                                                        </span>
                                                        <select
                                                            aria-label={`Modo da etapa PAS ${st.stage}`}
                                                            value={st.mode}
                                                            onChange={(e) =>
                                                                updateStage(idx, {
                                                                    mode: parseStageMode(
                                                                        e.target.value
                                                                    )
                                                                })
                                                            }
                                                            className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                                                        >
                                                            <option value="argumento">
                                                                AP direto
                                                            </option>
                                                            <option value="boletim">
                                                                Boletim (EBP + NR)
                                                            </option>
                                                            <option value="questoes">
                                                                Por questões
                                                            </option>
                                                        </select>
                                                    </label>

                                                    {st.mode === 'argumento' ? (
                                                        <LabeledNumberInput
                                                            label={`AP${st.stage}`}
                                                            signed
                                                            className="text-xs font-medium text-foreground"
                                                            type="text"
                                                            inputMode="decimal"
                                                            placeholder={`Ex.: ${st.stage === 1 ? '10,500' : '15,250'}`}
                                                            value={st.apInput}
                                                            onChange={(e) =>
                                                                updateStage(idx, {
                                                                    apInput: e.target.value
                                                                })
                                                            }
                                                        />
                                                    ) : (
                                                        <div className="rounded-lg bg-muted/40 p-2 text-[11px]">
                                                            <p className="text-muted-foreground">
                                                                Calculado via{' '}
                                                                <strong className="text-foreground">
                                                                    {st.mode === 'boletim'
                                                                        ? 'Boletim oficial'
                                                                        : 'Questões'}
                                                                </strong>
                                                                : AP{st.stage} ={' '}
                                                                <strong className="font-mono text-foreground">
                                                                    {res.apEffective !== null
                                                                        ? formatPasScore(
                                                                              res.apEffective
                                                                          )
                                                                        : 'pendente'}
                                                                </strong>
                                                            </p>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    if (st.mode === 'questoes') {
                                                                        updateDraft((p) => ({
                                                                            ...p,
                                                                            tab: 'questoes',
                                                                            activeQuestionStage:
                                                                                st.stage
                                                                        }));
                                                                    } else {
                                                                        updateDraft((p) => ({
                                                                            ...p,
                                                                            tab: 'boletim'
                                                                        }));
                                                                    }
                                                                }}
                                                                className="mt-1 font-medium text-primary hover:underline"
                                                            >
                                                                Editar dados desta etapa →
                                                            </button>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    )}

                    {/* MODO 2: BOLETIM DE DESEMPENHO */}
                    {draft.tab === 'boletim' && (
                        <Card className="flex flex-col gap-4 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    <h2 className="text-sm font-semibold text-foreground">
                                        Modo 2 — Dados do Boletim de Desempenho (EBP1, EBP2 e
                                        Redação)
                                    </h2>
                                    <HelpHint topic={PAS_HELP_TOPICS.app1_app2_apnr} compact />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowParamsRef((prev) => !prev)}
                                    className="text-xs font-medium text-primary hover:underline"
                                >
                                    {showParamsRef
                                        ? 'Ocultar tabela de Média e DP'
                                        : 'Ver Média e DP oficiais'}
                                </button>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="flex items-center gap-1 font-medium text-foreground">
                                        Subprograma padrão das etapas
                                        <HelpHint
                                            topic={PAS_HELP_TOPICS.subprograma_media_dp}
                                            compact
                                        />
                                    </span>
                                    <select
                                        aria-label="Subprograma do PAS"
                                        value={draft.defaultSubprograma}
                                        onChange={(e) => {
                                            const sub = e.target.value;
                                            updateDraft((prev) => ({
                                                ...prev,
                                                defaultSubprograma: sub,
                                                stages: toStageTuple(prev.stages, (s) => ({
                                                    ...s,
                                                    subprograma: sub
                                                }))
                                            }));
                                        }}
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                                    >
                                        {availableSubprogramas.map((sub) => (
                                            <option key={sub} value={sub}>
                                                Subprograma {sub}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="font-medium text-foreground">
                                        Língua Estrangeira (Parte 1)
                                    </span>
                                    <select
                                        aria-label="Língua estrangeira"
                                        value={draft.defaultLanguage}
                                        onChange={(e) => {
                                            const lang = parseLanguage(e.target.value);
                                            updateDraft((prev) => ({
                                                ...prev,
                                                defaultLanguage: lang,
                                                stages: toStageTuple(prev.stages, (s) => ({
                                                    ...s,
                                                    language: lang
                                                }))
                                            }));
                                        }}
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                                    >
                                        {PAS_LANGUAGES.map((lang) => (
                                            <option key={lang.id} value={lang.id}>
                                                {lang.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            {showParamsRef && (
                                <div className="overflow-x-auto rounded-xl border border-border/70">
                                    <table className="w-full text-left text-xs">
                                        <thead className="border-b border-border/60 bg-muted/40 text-muted-foreground">
                                            <tr>
                                                <th className="px-2 py-2 font-medium sm:px-3">
                                                    Etapa
                                                </th>
                                                <th className="px-2 py-2 font-medium sm:px-3">
                                                    Parte 1 (Média / DP)
                                                </th>
                                                <th className="px-2 py-2 font-medium sm:px-3">
                                                    Parte 2 (Média / DP)
                                                </th>
                                                <th className="px-2 py-2 font-medium sm:px-3">
                                                    Redação (Média / DP)
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-border/40">
                                            {([1, 2, 3] as const).map((stageNum) => {
                                                const prog = paramsByCycle.get(
                                                    draft.defaultSubprograma
                                                );
                                                const sp = prog?.etapas?.[String(stageNum)];
                                                const p1 = resolvePart1Stats(
                                                    sp,
                                                    draft.defaultLanguage
                                                );
                                                return (
                                                    <tr key={stageNum}>
                                                        <td className="px-2 py-2 font-medium sm:px-3">
                                                            PAS {stageNum}
                                                        </td>
                                                        <td className="px-2 py-2 font-mono sm:px-3">
                                                            {p1
                                                                ? `${fixed(p1.media)} / ${fixed(p1.desvio_padrao)}`
                                                                : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 font-mono sm:px-3">
                                                            {sp?.parte2
                                                                ? `${fixed(sp.parte2.media)} / ${fixed(sp.parte2.desvio_padrao)}`
                                                                : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 font-mono sm:px-3">
                                                            {sp?.redacao
                                                                ? `${fixed(sp.redacao.media)} / ${fixed(sp.redacao.desvio_padrao)}`
                                                                : '—'}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            <div className="min-w-0">
                                {[activeQIdx].map((idx) => {
                                    const st = draft.stages[idx];
                                    const res = total.stages[idx];
                                    return (
                                        <div
                                            key={st.stage}
                                            className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-semibold text-foreground">
                                                    PAS {st.stage} · Boletim
                                                </span>
                                                <select
                                                    aria-label={`Situação boletim PAS ${st.stage}`}
                                                    value={st.absent ? 'faltou' : st.status}
                                                    onChange={(e) => {
                                                        const v = e.target.value;
                                                        if (v === 'faltou')
                                                            updateStage(idx, { absent: true });
                                                        else
                                                            updateStage(idx, {
                                                                absent: false,
                                                                status: parseStageStatus(v)
                                                            });
                                                    }}
                                                    className="h-7 rounded-md border border-border bg-background px-1.5 text-[11px]"
                                                >
                                                    <option value="realizada">Realizada</option>
                                                    <option value="hipotetico">Hipotética</option>
                                                    <option value="nao_realizada">
                                                        Não realizada
                                                    </option>
                                                    <option value="faltou">Faltou</option>
                                                </select>
                                            </div>

                                            {!st.absent && st.status !== 'nao_realizada' && (
                                                <>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <label className="flex flex-col gap-1 text-[11px]">
                                                            <span className="text-muted-foreground">
                                                                Subprograma
                                                            </span>
                                                            <select
                                                                value={st.subprograma}
                                                                onChange={(e) =>
                                                                    updateStage(idx, {
                                                                        subprograma: e.target.value
                                                                    })
                                                                }
                                                                className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
                                                            >
                                                                {availableSubprogramas.map(
                                                                    (sub) => (
                                                                        <option
                                                                            key={sub}
                                                                            value={sub}
                                                                        >
                                                                            {sub}
                                                                        </option>
                                                                    )
                                                                )}
                                                            </select>
                                                        </label>
                                                        <label className="flex flex-col gap-1 text-[11px]">
                                                            <span className="text-muted-foreground">
                                                                Cálculo
                                                            </span>
                                                            <select
                                                                value={st.mode}
                                                                onChange={(e) =>
                                                                    updateStage(idx, {
                                                                        mode: parseStageMode(
                                                                            e.target.value
                                                                        )
                                                                    })
                                                                }
                                                                className="h-8 rounded-lg border border-border bg-background px-2 text-xs"
                                                            >
                                                                <option value="boletim">
                                                                    Boletim (EBP+NR)
                                                                </option>
                                                                <option value="argumento">
                                                                    Informar AP direto
                                                                </option>
                                                                <option value="questoes">
                                                                    Por questões
                                                                </option>
                                                            </select>
                                                        </label>
                                                    </div>

                                                    {st.mode === 'argumento' && (
                                                        <LabeledNumberInput
                                                            label={`AP${st.stage}`}
                                                            signed
                                                            className="text-xs"
                                                            type="text"
                                                            inputMode="decimal"
                                                            value={st.apInput}
                                                            onChange={(e) =>
                                                                updateStage(idx, {
                                                                    apInput: e.target.value
                                                                })
                                                            }
                                                        />
                                                    )}
                                                    <>
                                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                            <LabeledNumberInput
                                                                label="EBP1"
                                                                signed
                                                                help={
                                                                    <HelpHint
                                                                        topic={
                                                                            PAS_HELP_TOPICS.ebp1_ebp2
                                                                        }
                                                                        compact
                                                                    />
                                                                }
                                                                className="text-[11px]"
                                                                type="text"
                                                                inputMode="decimal"
                                                                placeholder="Ex.: 4,2"
                                                                value={st.ebp1Input}
                                                                onChange={(e) =>
                                                                    updateStage(idx, {
                                                                        mode: 'boletim',
                                                                        ebp1Input: e.target.value
                                                                    })
                                                                }
                                                            />
                                                            <LabeledNumberInput
                                                                label="EBP2"
                                                                signed
                                                                className="text-[11px]"
                                                                type="text"
                                                                inputMode="decimal"
                                                                placeholder="Ex.: 42,5"
                                                                value={st.ebp2Input}
                                                                onChange={(e) =>
                                                                    updateStage(idx, {
                                                                        mode: 'boletim',
                                                                        ebp2Input: e.target.value
                                                                    })
                                                                }
                                                            />
                                                            <LabeledNumberInput
                                                                label="NR"
                                                                help={
                                                                    <HelpHint
                                                                        topic={
                                                                            PAS_HELP_TOPICS.redacao_nr
                                                                        }
                                                                        compact
                                                                    />
                                                                }
                                                                className="text-[11px]"
                                                                type="text"
                                                                inputMode="decimal"
                                                                placeholder="Ex.: 7,5"
                                                                value={st.nrInput}
                                                                onChange={(e) =>
                                                                    updateStage(idx, {
                                                                        mode: 'boletim',
                                                                        nrInput: e.target.value
                                                                    })
                                                                }
                                                            />
                                                        </div>

                                                        {res.apEffective !== null && (
                                                            <div className="rounded-lg bg-muted/40 px-2.5 py-2 text-[11px]">
                                                                <div className="flex flex-wrap justify-between gap-1 font-mono">
                                                                    <span>
                                                                        APP1: {fixed(res.app1)}
                                                                    </span>
                                                                    <span>
                                                                        APP2: {fixed(res.app2)}
                                                                    </span>
                                                                    <span>
                                                                        APNR: {fixed(res.apnr)}
                                                                    </span>
                                                                </div>
                                                                <p className="mt-1 font-semibold text-foreground">
                                                                    AP{st.stage} ={' '}
                                                                    {formatPasScore(
                                                                        res.apEffective
                                                                    )}
                                                                </p>
                                                            </div>
                                                        )}
                                                    </>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    )}

                    {/* MODO 3: ESTIMATIVA POR QUESTÕES E REDAÇÃO */}
                    {draft.tab === 'questoes' && (
                        <Card className="flex flex-col gap-4 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    <h2 className="text-sm font-semibold text-foreground">
                                        Modo 3 — Estimativa por questões (Tipos A, B, C, D e
                                        Redação)
                                    </h2>
                                    <HelpHint topic={PAS_HELP_TOPICS.itens_abcd} compact />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="text-muted-foreground">
                                        Situação PAS {activeQStage.stage}
                                    </span>
                                    <select
                                        value={activeQStage.absent ? 'faltou' : activeQStage.status}
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            if (v === 'faltou')
                                                updateStage(activeQIdx, { absent: true });
                                            else
                                                updateStage(activeQIdx, {
                                                    absent: false,
                                                    status: parseStageStatus(v)
                                                });
                                        }}
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                                    >
                                        <option value="realizada">Já realizada</option>
                                        <option value="hipotetico">Hipotética (simulação)</option>
                                        <option value="nao_realizada">Ainda não realizada</option>
                                        <option value="faltou">Faltou</option>
                                    </select>
                                </label>
                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="text-muted-foreground">
                                        Subprograma (Média/DP)
                                    </span>
                                    <select
                                        value={activeQStage.subprograma}
                                        onChange={(e) =>
                                            updateStage(activeQIdx, {
                                                subprograma: e.target.value
                                            })
                                        }
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                                    >
                                        {availableSubprogramas.map((sub) => (
                                            <option key={sub} value={sub}>
                                                {sub}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="text-muted-foreground">
                                        Língua Estrangeira
                                    </span>
                                    <select
                                        value={activeQStage.language}
                                        onChange={(e) =>
                                            updateStage(activeQIdx, {
                                                language: parseLanguage(e.target.value)
                                            })
                                        }
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                                    >
                                        {PAS_LANGUAGES.map((l) => (
                                            <option key={l.id} value={l.id}>
                                                {l.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>

                            {!activeQStage.absent && activeQStage.status !== 'nao_realizada' && (
                                <>
                                    <div className="grid grid-cols-1 gap-4">
                                        <StageXField
                                            x={activeQResult.x}
                                            value={manualX(
                                                activeQStage.part1Items,
                                                activeQStage.part2Items
                                            )}
                                            onChange={(customX) =>
                                                updateStage(activeQIdx, {
                                                    mode: 'questoes',
                                                    part1Items: {
                                                        ...activeQStage.part1Items,
                                                        customX: ''
                                                    },
                                                    part2Items: {
                                                        ...activeQStage.part2Items,
                                                        customX
                                                    }
                                                })
                                            }
                                        />
                                        <PartItemsEditor
                                            title="Parte 1 · Língua Estrangeira (EBP1)"
                                            x={activeQResult.x}
                                            value={activeQStage.part1Items}
                                            onChange={(next) =>
                                                updateStage(activeQIdx, {
                                                    mode: 'questoes',
                                                    part1Items: next
                                                })
                                            }
                                            compact
                                        />
                                        <PartItemsEditor
                                            title="Parte 2 · Conhecimentos Gerais (EBP2)"
                                            x={activeQResult.x}
                                            value={activeQStage.part2Items}
                                            onChange={(next) =>
                                                updateStage(activeQIdx, {
                                                    mode: 'questoes',
                                                    part2Items: next
                                                })
                                            }
                                        />
                                    </div>

                                    {/* Redação (direta ou auxiliar NC/NE/TL) */}
                                    <div className="rounded-xl border border-border/70 p-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-semibold text-foreground">
                                                    Redação — PAS {activeQStage.stage}
                                                </span>
                                                <HelpHint
                                                    topic={PAS_HELP_TOPICS.redacao_nr}
                                                    compact
                                                />
                                            </div>
                                            <div className="flex gap-1">
                                                <Button
                                                    type="button"
                                                    size="xs"
                                                    variant={
                                                        activeQStage.essayMode === 'direta'
                                                            ? 'default'
                                                            : 'outline'
                                                    }
                                                    onClick={() =>
                                                        updateStage(activeQIdx, {
                                                            mode: 'questoes',
                                                            essayMode: 'direta'
                                                        })
                                                    }
                                                >
                                                    Nota final (NR)
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="xs"
                                                    variant={
                                                        activeQStage.essayMode === 'auxiliar'
                                                            ? 'default'
                                                            : 'outline'
                                                    }
                                                    onClick={() =>
                                                        updateStage(activeQIdx, {
                                                            mode: 'questoes',
                                                            essayMode: 'auxiliar'
                                                        })
                                                    }
                                                >
                                                    Calcular por NC, NE e TL
                                                </Button>
                                            </div>
                                        </div>

                                        {activeQStage.essayMode === 'direta' ? (
                                            <LabeledNumberInput
                                                label="Nota estimada da Redação (0 a 10)"
                                                max={10}
                                                className="mt-2.5 max-w-xs text-xs"
                                                type="text"
                                                inputMode="decimal"
                                                value={activeQStage.nrInput}
                                                onChange={(e) =>
                                                    updateStage(activeQIdx, {
                                                        mode: 'questoes',
                                                        nrInput: e.target.value
                                                    })
                                                }
                                                placeholder="Ex.: 7,500"
                                            />
                                        ) : (
                                            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-4">
                                                <LabeledNumberInput
                                                    label="NC (Conteúdo, 0–10)"
                                                    className="text-[11px]"
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    max="10"
                                                    value={activeQStage.essayHelper.nc}
                                                    onChange={(e) =>
                                                        updateStage(activeQIdx, {
                                                            mode: 'questoes',
                                                            essayHelper: {
                                                                ...activeQStage.essayHelper,
                                                                nc: e.target.value
                                                            }
                                                        })
                                                    }
                                                />
                                                <LabeledNumberInput
                                                    label="NE (Erros gramaticais)"
                                                    className="text-[11px]"
                                                    type="number"
                                                    min="0"
                                                    value={activeQStage.essayHelper.ne}
                                                    onChange={(e) =>
                                                        updateStage(activeQIdx, {
                                                            mode: 'questoes',
                                                            essayHelper: {
                                                                ...activeQStage.essayHelper,
                                                                ne: e.target.value
                                                            }
                                                        })
                                                    }
                                                />
                                                <LabeledNumberInput
                                                    label="TL (Linhas, 1–30)"
                                                    className="text-[11px]"
                                                    type="number"
                                                    min="1"
                                                    max="30"
                                                    value={activeQStage.essayHelper.tl}
                                                    onChange={(e) =>
                                                        updateStage(activeQIdx, {
                                                            mode: 'questoes',
                                                            essayHelper: {
                                                                ...activeQStage.essayHelper,
                                                                tl: e.target.value
                                                            }
                                                        })
                                                    }
                                                />
                                                <div className="flex flex-col justify-center rounded-lg bg-muted/40 px-3 py-1.5 text-xs">
                                                    <span className="text-[11px] text-muted-foreground">
                                                        NR calculada
                                                    </span>
                                                    <strong className="font-mono text-sm">
                                                        {fixed(
                                                            computeEssayNote(
                                                                activeQStage.essayHelper
                                                            ).nr
                                                        )}
                                                    </strong>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Resultado parcial desta etapa */}
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 px-3.5 py-2.5 text-xs">
                                        <div className="space-y-0.5">
                                            <p className="font-medium text-foreground">
                                                Resultado na {activeQStage.stage}ª etapa (
                                                {activeQStage.subprograma})
                                            </p>
                                            <p className="text-[11px] text-muted-foreground">
                                                EBP1: <strong>{fixed(activeQResult.ebp1)}</strong> ·
                                                EBP2: <strong>{fixed(activeQResult.ebp2)}</strong> ·
                                                NR: <strong>{fixed(activeQResult.nr)}</strong>
                                                {activeProgram?.n_candidatos
                                                    ? ` · Base: ${formatIndicatorNumber(activeProgram.n_candidatos)} candidatos`
                                                    : ''}
                                            </p>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-[11px] text-muted-foreground">
                                                Argumento Padronizado
                                            </span>
                                            <p className="font-mono text-lg font-bold text-foreground">
                                                {activeQResult.apEffective !== null
                                                    ? formatPasScore(activeQResult.apEffective)
                                                    : '—'}
                                            </p>
                                        </div>
                                    </div>
                                </>
                            )}
                        </Card>
                    )}

                    {/* MODO 4: QUANTO PRECISO TIRAR */}
                    {draft.tab === 'meta' && (
                        <Card className="flex flex-col gap-4 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                    <h2 className="text-sm font-semibold text-foreground">
                                        Modo 4 — Quanto preciso tirar nas etapas restantes?
                                    </h2>
                                    <HelpHint topic={PAS_HELP_TOPICS.af} compact />
                                </div>
                                <Badge variant="outline">
                                    Separa meta de AP vs estimativa de acertos
                                </Badge>
                            </div>

                            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                                <label className="flex flex-col gap-1 text-xs">
                                    <span className="text-muted-foreground">
                                        Referência da nota de corte
                                    </span>
                                    <select
                                        value={draft.targetCycleMode}
                                        onChange={(e) =>
                                            updateDraft((p) => ({
                                                ...p,
                                                targetCycleMode: e.target.value
                                            }))
                                        }
                                        className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                                    >
                                        <option value="latest">
                                            Último ciclo oficial do curso
                                        </option>
                                        <option value="average">Média histórica do curso</option>
                                        {quotaCutoffs
                                            .filter((c) => c.minimo !== null)
                                            .map((c) => (
                                                <option key={c.ciclo} value={c.ciclo}>
                                                    Ciclo {c.ciclo} ({formatPasScore(c.minimo)})
                                                </option>
                                            ))}
                                        <option value="custom">
                                            Digitar nota alvo manualmente
                                        </option>
                                    </select>
                                </label>

                                <a
                                    href="#curso-desejado"
                                    className="self-center text-sm font-medium text-primary hover:underline"
                                >
                                    {selectedCourse?.name ?? 'Selecionar curso desejado'} ·{' '}
                                    {PAS_QUOTA_CHOICES.find(
                                        ([id]) => id === draft.targetQuotaId
                                    )?.[1] ?? 'Modalidade'}
                                </a>

                                {draft.targetCycleMode === 'custom' ? (
                                    <LabeledNumberInput
                                        label="Argumento Final desejado (AF)"
                                        className="text-xs"
                                        type="text"
                                        inputMode="decimal"
                                        placeholder="Ex.: 45,000"
                                        value={draft.customTargetAf}
                                        onChange={(e) =>
                                            updateDraft((p) => ({
                                                ...p,
                                                customTargetAf: e.target.value
                                            }))
                                        }
                                    />
                                ) : (
                                    <div className="flex flex-col justify-center rounded-lg border border-border/60 bg-muted/30 px-3 py-1.5 text-xs">
                                        <span className="text-[11px] text-muted-foreground">
                                            {selectedTargetCutoff.label}
                                        </span>
                                        <strong className="font-mono text-sm text-foreground">
                                            {selectedTargetCutoff.value !== null
                                                ? formatPasScore(selectedTargetCutoff.value)
                                                : 'Selecione um curso abaixo'}
                                        </strong>
                                    </div>
                                )}
                            </div>

                            <p className="text-xs text-muted-foreground">
                                Marque nas abas anteriores quais etapas você já fez (status{' '}
                                <em>Já realizada</em>) e deixe as que faltam como{' '}
                                <em>Ainda não realizada</em> para calcular a meta exatamente sobre o
                                que resta fazer.
                            </p>

                            {targetSolver && targetSolver.remainingStages.length === 0 && (
                                <div className="rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3 text-xs text-muted-foreground">
                                    Todas as 3 etapas estão marcadas como realizadas. Para simular o
                                    que falta, altere a etapa futura (ex.: PAS 3) para{' '}
                                    <strong>Ainda não realizada</strong> na aba 1.
                                </div>
                            )}

                            {targetSolver && targetSolver.remainingStages.length > 0 && (
                                <div className="flex flex-col gap-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.04] px-3.5 py-2.5 text-xs">
                                        <div>
                                            <p className="font-semibold text-foreground">
                                                Etapas restantes:{' '}
                                                {targetSolver.remainingStages
                                                    .map((s) => `PAS ${s}`)
                                                    .join(', ')}
                                            </p>
                                            <p className="text-[11px] text-muted-foreground">
                                                Base estatística usada na tradução para escore
                                                bruto: {draft.defaultSubprograma} ·{' '}
                                                {
                                                    PAS_LANGUAGES.find(
                                                        (l) => l.id === draft.defaultLanguage
                                                    )?.label
                                                }
                                            </p>
                                        </div>
                                        {targetSolver.uniformApNeeded !== null && (
                                            <div className="sm:text-right">
                                                <span className="text-[11px] text-muted-foreground">
                                                    Meta uniforme exata de AP
                                                </span>
                                                <p className="font-mono text-base font-bold text-primary">
                                                    {formatPasScore(targetSolver.uniformApNeeded)}{' '}
                                                    por etapa
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    {essayFloor !== null && (
                                        <p className="text-xs text-muted-foreground">
                                            Redação:{' '}
                                            {targetSolver.remainingStages.length > 1
                                                ? 'média ponderada'
                                                : 'nota'}{' '}
                                            de pelo menos{' '}
                                            <strong className="font-mono text-foreground">
                                                {fixed(essayFloor)}
                                            </strong>{' '}
                                            no que falta. Abaixo disso, o edital elimina
                                            {essayFloor > 10
                                                ? ', e a nota máxima é 10: não dá mais para alcançar'
                                                : ''}
                                            .
                                        </p>
                                    )}

                                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                                        {targetSolver.scenarios.map((scenario) => (
                                            <div
                                                key={scenario.id}
                                                className="flex flex-col gap-2 rounded-xl border border-border/70 p-3 text-xs"
                                            >
                                                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                                    <Sparkles
                                                        className="size-3.5 text-primary"
                                                        aria-hidden="true"
                                                    />
                                                    <span>{scenario.label}</span>
                                                </div>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {scenario.description}
                                                </p>
                                                <div className="flex flex-col gap-2 pt-1">
                                                    {targetSolver.remainingStages.map((st) => {
                                                        const req =
                                                            scenario.estimatedRequirements[st];
                                                        if (!req) return null;
                                                        return (
                                                            <div
                                                                key={st}
                                                                className={cn(
                                                                    'rounded-lg border px-2.5 py-2',
                                                                    req.feasible
                                                                        ? 'border-border/60 bg-muted/25'
                                                                        : 'border-destructive/40 bg-destructive/10'
                                                                )}
                                                            >
                                                                <div className="flex items-center justify-between font-semibold">
                                                                    <span>PAS {st}</span>
                                                                    <span className="font-mono text-primary">
                                                                        Meta AP:{' '}
                                                                        {formatPasScore(
                                                                            req.neededAp
                                                                        )}
                                                                    </span>
                                                                </div>
                                                                <p className="mt-1 text-[11px] text-muted-foreground">
                                                                    Estimativa com NR ≈{' '}
                                                                    {fixed(req.assumedNr, 1)} e EBP1
                                                                    ≈ {fixed(req.assumedEbp1, 1)}:
                                                                </p>
                                                                <p className="text-[11px] font-medium text-foreground">
                                                                    EBP2 ≈{' '}
                                                                    {fixed(req.neededEbp2, 2)} pts
                                                                    {req.netTipoAEquivalent !== null
                                                                        ? ` (cerca de ${req.netTipoAEquivalent} itens A líquidos, com X\u00a0=\u00a0${fixed(itemX)})`
                                                                        : ''}
                                                                </p>
                                                                {!req.feasible && (
                                                                    <p className="mt-1 text-[11px] font-medium text-destructive">
                                                                        {req.note}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </Card>
                    )}
                </div>
                <div className="min-w-0 desk:sticky desk:top-4 desk:max-h-[calc(100dvh-2rem)] desk:overflow-y-auto">
                    {/* Cartão resumo do resultado calculado */}
                    <Card className="flex flex-col gap-3 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                    <span>
                                        {total.hasAllStages
                                            ? 'Argumento Final calculado (AF)'
                                            : total.partialWeightedSum !== null
                                              ? `Argumento Parcial (peso ${total.completedWeights} de 6 preenchido)`
                                              : 'Preencha ao menos uma etapa realizada ou hipotética'}
                                    </span>
                                    <HelpHint topic={PAS_HELP_TOPICS.af} compact />
                                </div>
                                <div className="flex flex-wrap items-baseline gap-2.5">
                                    <span
                                        className={cn(
                                            'font-mono text-3xl font-bold tracking-tight',
                                            total.eliminated
                                                ? 'text-destructive'
                                                : total.hasAllStages
                                                  ? 'text-foreground'
                                                  : total.partialWeightedSum !== null
                                                    ? 'text-success'
                                                    : 'text-muted-foreground'
                                        )}
                                    >
                                        {total.hasAllStages && total.af !== null
                                            ? formatPasScore(total.af)
                                            : total.partialWeightedSum !== null
                                              ? formatPasScore(total.partialWeightedSum)
                                              : '—'}
                                    </span>
                                    {total.eliminated ? (
                                        <Badge variant="destructive">
                                            Critério eliminatório detectado
                                        </Badge>
                                    ) : total.hasAllStages ? (
                                        <Badge variant="secondary">3 etapas completas</Badge>
                                    ) : (
                                        <Badge variant="outline">Simulação incompleta</Badge>
                                    )}
                                </div>
                            </div>

                            {selectedTargetCutoff.value !== null &&
                                total.af !== null &&
                                !total.eliminated && (
                                    <div
                                        className={cn(
                                            'rounded-xl border px-3 py-2 text-xs',
                                            total.af >= selectedTargetCutoff.value
                                                ? 'border-success/40 bg-success/10 text-foreground'
                                                : 'border-warning/40 bg-warning/10 text-foreground'
                                        )}
                                    >
                                        <p className="font-semibold">
                                            {total.af >= selectedTargetCutoff.value
                                                ? `Acima do corte de referência (+${formatPasScore(roundHalfUp(total.af - selectedTargetCutoff.value, 3))})`
                                                : `Faltam ${formatPasScore(roundHalfUp(selectedTargetCutoff.value - total.af, 3))} pts para o corte`}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            {selectedCourse ? `${selectedCourse.name} · ` : ''}
                                            Corte {formatPasScore(selectedTargetCutoff.value)}
                                        </p>
                                    </div>
                                )}
                        </div>

                        {/* Alertas de eliminação ou observações oficiais */}
                        {total.eliminationReasons.length > 0 && (
                            <div
                                role="alert"
                                className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-foreground"
                            >
                                <AlertTriangle
                                    className="mt-0.5 size-4 shrink-0 text-destructive"
                                    aria-hidden="true"
                                />
                                <ul className="list-disc space-y-0.5 pl-3">
                                    {total.eliminationReasons.map((reason) => (
                                        <li key={reason}>{reason}</li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {total.warnings.length > 0 && (
                            <div className="flex flex-wrap items-start gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                                {total.warnings.map((w) => (
                                    <span key={w} className="inline-flex items-center gap-1">
                                        · {w}
                                    </span>
                                ))}
                            </div>
                        )}

                        {/* Resumo das 3 etapas lado a lado */}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 desk:grid-cols-1">
                            {total.stages.map((st) => (
                                <div
                                    key={st.stage}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs"
                                >
                                    <div>
                                        <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                            <span>PAS {st.stage}</span>
                                            <Badge variant="outline" className="text-[10px]">
                                                peso {st.weight}
                                            </Badge>
                                        </div>
                                        <p className="text-[11px] text-muted-foreground">
                                            {st.absent
                                                ? 'Falta informada'
                                                : st.status === 'nao_realizada'
                                                  ? 'Ainda não realizada'
                                                  : st.status === 'hipotetico'
                                                    ? 'Hipótese'
                                                    : 'Realizada'}
                                            {' · '}
                                            {st.mode === 'argumento'
                                                ? 'AP direto'
                                                : st.mode === 'boletim'
                                                  ? 'Boletim'
                                                  : 'Questões'}
                                        </p>
                                    </div>
                                    <span className="font-mono text-sm font-semibold text-foreground">
                                        {st.apEffective !== null
                                            ? formatPasScore(st.apEffective)
                                            : '—'}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </Card>
                </div>
            </div>

            {/* SELEÇÃO UNIFICADA DE CURSO E HISTÓRICO CEBRASPE */}
            <Card id="curso-desejado" className="flex scroll-mt-4 flex-col gap-4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                        <Award className="size-4 text-primary" aria-hidden="true" />
                        <h2 className="text-sm font-semibold text-foreground">
                            Curso desejado e cortes oficiais (Cebraspe PAS)
                        </h2>
                    </div>
                    {selectedCourse && (
                        <Link
                            to="/comparar-cursos"
                            search={{ cursoA: selectedCourse.id }}
                            className="text-xs font-medium text-primary hover:underline"
                        >
                            Comparar com outro curso →
                        </Link>
                    )}
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="md:col-span-2">
                        <CourseSelector
                            label="Curso na UnB (catálogo completo)"
                            courses={courses}
                            value={selectedCourse}
                            loading={coursesQuery.isLoading}
                            indicatorsMap={indicatorsMap}
                            onChange={(course) =>
                                updateDraft((p) => ({ ...p, targetCourseId: course?.id ?? null }))
                            }
                        />
                    </div>
                    <label className="flex flex-col gap-2 text-xs">
                        <span className="font-semibold tracking-wide text-muted-foreground uppercase">
                            Modalidade / Cota
                        </span>
                        <select
                            aria-label="Modalidade do corte"
                            value={draft.targetQuotaId}
                            onChange={(e) =>
                                updateDraft((p) => ({ ...p, targetQuotaId: e.target.value }))
                            }
                            className="h-10 rounded-xl border border-border bg-background px-2.5 text-xs text-foreground"
                        >
                            {PAS_QUOTA_CHOICES.map(([qid, qlabel]) => (
                                <option key={qid} value={qid}>
                                    {qlabel}
                                </option>
                            ))}
                        </select>
                        {draft.targetQuotaId === 'trans' && (
                            <span className="text-muted-foreground">
                                Começa no Subprograma 2025–2027 e ainda não tem corte.
                            </span>
                        )}
                    </label>
                </div>

                {selectedCourse && (courseDetail?.vagas_zeradas_pas?.length ?? 0) > 0 && (
                    <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
                        <strong>Registro oficial de 0 selecionados:</strong>{' '}
                        {(courseDetail?.vagas_zeradas_pas ?? [])
                            .map((item) => {
                                const cicloStr = typeof item.ciclo === 'string' ? item.ciclo : '—';
                                const vagasStr =
                                    typeof item.vagas_ofertadas === 'number'
                                        ? String(item.vagas_ofertadas)
                                        : '—';
                                return `PAS ${cicloStr} teve ${vagasStr} vagas ofertadas e 0 selecionados (sem nota de corte válida)`;
                            })
                            .join('; ')}
                        .
                    </div>
                )}

                {selectedCourse && quotaCutoffs.length > 0 && (
                    <>
                        {/* Gráfico histórico de cortes vs AF simulado */}
                        {quotaCutoffs.some((r) => r.minimo !== null) && (
                            <div className="rounded-xl border border-border/60 p-3">
                                <p className="mb-2 text-xs font-medium text-muted-foreground">
                                    Evolução histórica do corte na modalidade escolhida
                                    {total.af !== null ? ' vs seu AF simulado' : ''}
                                </p>
                                <ChartContainer config={CHART_CONFIG} className="h-52 w-full">
                                    <LineChart
                                        data={quotaCutoffs
                                            .filter((r) => r.minimo !== null)
                                            .toReversed()}
                                        margin={{ top: 10, right: 20, left: 0, bottom: 4 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                                        <XAxis
                                            dataKey="ciclo"
                                            fontSize={11}
                                            interval="preserveStartEnd"
                                            minTickGap={24}
                                        />
                                        <YAxis fontSize={11} width={45} />
                                        <ChartTooltip content={<ChartTooltipContent />} />
                                        <Line
                                            type="linear"
                                            dataKey="minimo"
                                            name="Nota de corte"
                                            style={{ stroke: 'var(--info)' }}
                                            stroke="var(--info)"
                                            strokeWidth={2.5}
                                            dot={{
                                                r: 4,
                                                fill: 'var(--card)',
                                                stroke: 'var(--info)',
                                                strokeWidth: 2
                                            }}
                                        />
                                        <Line
                                            type="linear"
                                            dataKey="maximo"
                                            name="Máxima aprovada"
                                            style={{ stroke: 'var(--muted-foreground)' }}
                                            stroke="var(--muted-foreground)"
                                            strokeDasharray="4 4"
                                            strokeWidth={1.5}
                                            dot={{
                                                r: 2.5,
                                                fill: 'var(--card)',
                                                stroke: 'var(--muted-foreground)'
                                            }}
                                        />
                                        {total.af !== null && !total.eliminated && (
                                            <ReferenceLine
                                                y={total.af}
                                                style={{ stroke: 'var(--success)' }}
                                                stroke="var(--success)"
                                                strokeWidth={2}
                                                strokeDasharray="5 3"
                                                label={{
                                                    value: `Seu AF (${formatPasScore(total.af)})`,
                                                    fill: 'var(--success)',
                                                    fontSize: 11,
                                                    position: 'insideTopRight'
                                                }}
                                            />
                                        )}
                                    </LineChart>
                                </ChartContainer>
                            </div>
                        )}

                        <div className="overflow-x-auto rounded-xl border border-border/60">
                            <table className="w-full text-left text-xs">
                                <thead className="border-b border-border/60 bg-muted/40 text-muted-foreground">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Subprograma</th>
                                        <th className="px-3 py-2 font-medium whitespace-nowrap">
                                            Mínimo
                                        </th>
                                        <th className="px-3 py-2 font-medium whitespace-nowrap">
                                            Máximo
                                        </th>
                                        <th className="hidden px-3 py-2 font-medium sm:table-cell">
                                            Vagas / Demanda
                                        </th>
                                        <th className="hidden px-3 py-2 font-medium sm:table-cell">
                                            Origem
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/40">
                                    {quotaCutoffs.map((row) => (
                                        <tr key={row.ciclo}>
                                            <td className="px-3 py-2 font-medium whitespace-nowrap">
                                                {row.ciclo}
                                                {/* no celular, origem e vagas descem para baixo do ciclo */}
                                                <span className="mt-0.5 block text-[10px] font-normal whitespace-normal text-muted-foreground sm:hidden">
                                                    {row.fonte_origem === 'cebraspe-oficial'
                                                        ? 'Cebraspe oficial'
                                                        : 'Cache histórico'}
                                                    {row.vagas_ofertadas != null
                                                        ? ` · ${row.vagas_ofertadas} vagas`
                                                        : ''}
                                                    {row.demanda_total != null
                                                        ? ` · ${fixed(row.demanda_total, 2)} c/v`
                                                        : ''}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap text-foreground">
                                                {row.minimo !== null
                                                    ? formatPasScore(row.minimo)
                                                    : (row.observacao ?? 'Sem selecionados')}
                                            </td>
                                            <td className="px-3 py-2 font-mono whitespace-nowrap text-muted-foreground">
                                                {row.maximo !== null
                                                    ? formatPasScore(row.maximo)
                                                    : '—'}
                                            </td>
                                            <td className="hidden px-3 py-2 whitespace-nowrap text-muted-foreground sm:table-cell">
                                                {row.vagas_ofertadas != null
                                                    ? `${row.vagas_ofertadas} vagas`
                                                    : '—'}
                                                {row.demanda_total != null
                                                    ? ` · ${fixed(row.demanda_total, 2)} c/v`
                                                    : ''}
                                            </td>
                                            <td className="hidden px-3 py-2 sm:table-cell">
                                                <Badge variant="outline" className="text-[10px]">
                                                    {row.fonte_origem === 'cebraspe-oficial'
                                                        ? 'Cebraspe oficial'
                                                        : 'Cache histórico'}
                                                </Badge>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {quotaCutoffs.some((r) => r.minimo !== null && r.minimo < 0) && (
                            <p className="text-[11px] leading-snug text-muted-foreground">
                                Valores negativos aparecem nos boletins oficiais: o argumento do PAS
                                é uma nota padronizada (média e desvio-padrão), então pode ficar
                                abaixo de zero. Confira o PDF do ciclo pelo link de origem.
                            </p>
                        )}
                        <p className="text-[11px] leading-snug text-muted-foreground">
                            Acesso Enem: o boletim oficial atual não publica tabela de notas por
                            curso e cota, então o Followw não estima esse corte.
                        </p>
                    </>
                )}
            </Card>

            {/* CURSOS ALCANÇÁVEIS COM O AF CALCULADO */}
            {total.af !== null && !total.eliminated && (
                <Card className="flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                                <BookOpenCheck className="size-4 text-success" aria-hidden="true" />
                                <h2 className="text-sm font-semibold text-foreground">
                                    Cursos que você alcançaria ({reachableCourses.length})
                                </h2>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                                Cursos em que seu AF alcança o corte de algum sistema em que você
                                concorre: a modalidade escolhida, as menos restritivas e o
                                Universal. Usa o último ciclo com dado de cada um e não substitui a
                                apuração oficial.
                            </p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 desk:grid-cols-5">
                        <select
                            aria-label="Modalidade de ingresso dos cursos alcançáveis"
                            value={activeReachableQuota}
                            onChange={(e) => setReachableQuota(e.target.value)}
                            className="col-span-2 h-9 rounded-lg border border-border bg-background px-2 text-xs sm:col-span-3 desk:col-span-2"
                        >
                            {PAS_QUOTA_CHOICES.map(([id, label]) => (
                                <option key={id} value={id}>
                                    {label}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label="Filtrar campus nos cursos alcançáveis"
                            value={reachableCampus}
                            onChange={(e) => setReachableCampus(e.target.value)}
                            className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                            <option value="todos">Todos os campi</option>
                            <option value="Darcy Ribeiro">Darcy Ribeiro</option>
                            <option value="Gama (FCTE)">Gama (FCTE)</option>
                            <option value="Ceilândia (FCE)">Ceilândia (FCE)</option>
                            <option value="Planaltina (FUP)">Planaltina (FUP)</option>
                        </select>
                        <select
                            aria-label="Filtrar turno nos cursos alcançáveis"
                            value={reachableShift}
                            onChange={(e) => setReachableShift(e.target.value)}
                            className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                            <option value="todos">Todos os turnos</option>
                            {reachableShifts.map((shift) => (
                                <option key={shift} value={shift}>
                                    {shift}
                                </option>
                            ))}
                        </select>
                        <select
                            aria-label="Filtrar grau nos cursos alcançáveis"
                            value={reachableDegree}
                            onChange={(e) => setReachableDegree(e.target.value)}
                            className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                        >
                            <option value="todos">Todos os graus</option>
                            {reachableDegrees.map((degree) => (
                                <option key={degree} value={degree}>
                                    {degree}
                                </option>
                            ))}
                        </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                            type="checkbox"
                            checked={reachableOnlyVacancies}
                            onChange={(e) => setReachableOnlyVacancies(e.target.checked)}
                            className="size-4 accent-primary"
                        />
                        Só cursos que deixaram vagas sem preencher no último ciclo
                    </label>

                    {reachableCourses.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                            Nenhum curso com nota de corte publicada fica igual ou abaixo do seu AF
                            com essa modalidade e esses filtros.
                        </p>
                    ) : (
                        <>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {(showAllReachable
                                    ? reachableCourses
                                    : reachableCourses.slice(0, 9)
                                ).map(
                                    ({
                                        course,
                                        cutoff,
                                        cycle,
                                        system,
                                        margin,
                                        campus,
                                        vacancies
                                    }) => (
                                        <button
                                            key={course.id}
                                            type="button"
                                            aria-label={`Selecionar ${course.name} (${course.degree})`}
                                            onClick={() =>
                                                updateDraft((p) => ({
                                                    ...p,
                                                    targetCourseId: course.id
                                                }))
                                            }
                                            className="flex flex-col justify-between gap-1.5 rounded-xl border border-border/70 p-3 text-left text-xs transition-colors hover:border-primary/50 hover:bg-muted/30"
                                        >
                                            <div>
                                                <p className="leading-snug font-semibold break-words text-foreground">
                                                    {course.name}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {course.degree}
                                                    {course.shift
                                                        ? ` · ${course.shift}`
                                                        : ''} ·{' '}
                                                    {campus}
                                                </p>
                                                {activeReachableQuota !== 'universal' && (
                                                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                                                        Pelo corte de: {pasQuotaLabel(system)}
                                                    </p>
                                                )}
                                                {vacancies > 0 && (
                                                    <p className="mt-0.5 text-[11px] font-medium text-info">
                                                        {vacancies}{' '}
                                                        {vacancies === 1
                                                            ? 'vaga ficou sem preencher'
                                                            : 'vagas ficaram sem preencher'}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-1.5 text-[11px]">
                                                <span className="text-muted-foreground">
                                                    {cycle}:{' '}
                                                    <strong className="font-mono text-foreground">
                                                        {formatPasScore(cutoff)}
                                                    </strong>
                                                </span>
                                                <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-success">
                                                    <CheckCircle2
                                                        className="size-3"
                                                        aria-hidden="true"
                                                    />
                                                    +{formatPasScore(margin)}
                                                </span>
                                            </div>
                                        </button>
                                    )
                                )}
                            </div>
                            {reachableCourses.length > 9 && (
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => setShowAllReachable((prev) => !prev)}
                                    className="self-center"
                                >
                                    {showAllReachable
                                        ? 'Mostrar menos cursos'
                                        : `Mostrar todos os ${reachableCourses.length} cursos`}
                                </Button>
                            )}
                        </>
                    )}
                </Card>
            )}

            {/* Atalho visual para busca completa de indicadores */}
            <div className="flex items-center justify-center gap-2 pt-1 text-xs text-muted-foreground">
                <Compass className="size-3.5" aria-hidden="true" />
                <span>Quer explorar evasão e vestibular?</span>
                <Link to="/comparar-cursos" className="font-medium text-primary hover:underline">
                    Abrir Comparador de Cursos e Turnos
                </Link>
            </div>
        </div>
    );
}

/** O X vale para a prova inteira da etapa, por isso fica fora das duas partes. */
function StageXField({
    x,
    value,
    onChange
}: {
    x: number | null;
    value: string;
    onChange: (next: string) => void;
}) {
    return (
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border/70 p-3 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-foreground">
                        X da prova = <span className="font-mono">{fixed(x)}</span>
                    </span>
                    <HelpHint topic={PAS_HELP_TOPICS.parametro_x} compact />
                </div>
                <p className="text-[11px] text-muted-foreground">
                    Um só para as duas partes, calculado com o total de itens.
                </p>
            </div>
            <LabeledNumberInput
                label="X manual (opcional)"
                type="number"
                step="0.001"
                placeholder="Automático"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="w-36"
                inputClassName="h-10 px-2 text-sm"
            />
        </div>
    );
}

function PartItemsEditor({
    title,
    x,
    value,
    onChange,
    compact = false
}: {
    title: string;
    x: number | null;
    value: PasPartItemsInput;
    onChange: (next: PasPartItemsInput) => void;
    compact?: boolean;
}) {
    const [showAdvanced, setShowAdvanced] = useState(!compact);
    const calc = computeItemsScore(value, x);

    const setField = (field: keyof PasPartItemsInput, next: string) =>
        onChange({ ...value, [field]: next });

    return (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{title}</span>
            </div>

            {calc.errors.length > 0 && (
                <ul className="list-disc pl-4 text-xs font-medium text-destructive">
                    {calc.errors.map((error) => (
                        <li key={error}>{error}</li>
                    ))}
                </ul>
            )}

            {/* Itens Tipo A (principal em toda prova) */}
            <div className="rounded-lg bg-muted/30 p-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-foreground">
                        Tipo A (Certo / Errado: +1×X ou −1×X)
                    </span>
                    <HelpHint topic={PAS_HELP_TOPICS.penalidade_anuladas} compact />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    {(
                        [
                            ['Total', 'naTotal'],
                            ['Certas', 'naCorrect'],
                            ['Erradas', 'naWrong'],
                            ['Branco', 'naBlank'],
                            ['Anul.', 'naAnnulled']
                        ] as const
                    ).map(([lbl, key]) => (
                        <LabeledNumberInput
                            key={key}
                            label={lbl}
                            type="number"
                            inputMode="numeric"
                            value={value[key]}
                            onChange={(e) => setField(key, e.target.value)}
                            inputClassName="h-10 px-2 text-sm"
                            className="gap-0.5"
                        />
                    ))}
                </div>
            </div>

            <button
                type="button"
                onClick={() => setShowAdvanced((p) => !p)}
                className="self-start text-[11px] font-medium text-primary hover:underline"
            >
                {showAdvanced
                    ? 'Ocultar itens Tipo B, C e D'
                    : 'Configurar Tipo B, Tipo C e Discursiva (Tipo D)'}
            </button>

            {showAdvanced && (
                <div className="flex flex-col gap-2">
                    <div className="rounded-lg bg-muted/20 p-2">
                        <span className="mb-1 block text-[11px] font-medium text-foreground">
                            Tipo B (Numérica sem penalidade: +2×X)
                        </span>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            {(
                                [
                                    ['Total', 'nbTotal'],
                                    ['Certas', 'nbCorrect'],
                                    ['Branco', 'nbBlank'],
                                    ['Anul.', 'nbAnnulled']
                                ] as const
                            ).map(([lbl, key]) => (
                                <LabeledNumberInput
                                    key={key}
                                    label={lbl}
                                    type="number"
                                    inputMode="numeric"
                                    value={value[key]}
                                    onChange={(e) => setField(key, e.target.value)}
                                    inputClassName="h-10 px-2 text-sm"
                                    className="gap-0.5"
                                />
                            ))}
                        </div>
                    </div>

                    <div className="rounded-lg bg-muted/20 p-2">
                        <span className="mb-1 block text-[11px] font-medium text-foreground">
                            Tipo C (Múltipla escolha: +2×X / −0,667×X)
                        </span>
                        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                            {(
                                [
                                    ['Total', 'ncTotal'],
                                    ['Certas', 'ncCorrect'],
                                    ['Erradas', 'ncWrong'],
                                    ['Branco', 'ncBlank'],
                                    ['Anul.', 'ncAnnulled']
                                ] as const
                            ).map(([lbl, key]) => (
                                <LabeledNumberInput
                                    key={key}
                                    label={lbl}
                                    type="number"
                                    inputMode="numeric"
                                    value={value[key]}
                                    onChange={(e) => setField(key, e.target.value)}
                                    inputClassName="h-10 px-2 text-sm"
                                    className="gap-0.5"
                                />
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                        <LabeledNumberInput
                            label="Itens Tipo D (qtd)"
                            type="number"
                            placeholder="Ex.: 2"
                            value={value.ndTotal}
                            onChange={(e) => setField('ndTotal', e.target.value)}
                            inputClassName="h-10 px-2 text-sm"
                        />
                        <LabeledNumberInput
                            label="Pts Discursiva (ND)"
                            type="number"
                            step="0.01"
                            placeholder="Ex.: 3,5"
                            value={value.ndScore}
                            onChange={(e) => setField('ndScore', e.target.value)}
                            inputClassName="h-10 px-2 text-sm"
                        />
                    </div>
                </div>
            )}

            <div className="flex items-center justify-between border-t border-border/40 pt-1.5 text-xs">
                <span className="text-muted-foreground">Escore bruto estimado</span>
                <strong className="font-mono text-sm text-foreground">
                    {fixed(calc.rawScore)}
                </strong>
            </div>
        </div>
    );
}
