import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Award, Calculator, ExternalLink, Info, RotateCcw, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import { ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Input } from '#/components/ui/input';
import { STORAGE_KEYS, localStorageRepository } from '#/lib/local-storage';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import { menuVisible, useAppConfig } from '#/queries/app-config';
import { coursesQueryOptions } from '#/queries/courses';
import { courseIndicatorsQueryOptions, formatPasScore } from '#/queries/indicators';

export const Route = createFileRoute('/_app/simulador-pas')({
    head: () => ({ meta: [{ title: 'Simulador de nota do PAS | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Simulador de nota do PAS" /> },
    errorComponent: ErrorState,
    component: PasSimulatorPage
});

interface PasSimDraft {
    mode: 'argumentos' | 'brutos';
    ap1: string;
    ap2: string;
    ap3: string;
    p1: [string, string, string];
    p2: [string, string, string];
    red: [string, string, string];
    courseId: number | null;
    quotaId: string;
}

const DEFAULT_DRAFT: PasSimDraft = {
    mode: 'argumentos',
    ap1: '10',
    ap2: '15',
    ap3: '20',
    p1: ['5', '6', '6'],
    p2: ['40', '45', '50'],
    red: ['7', '7.5', '8'],
    courseId: null,
    quotaId: 'universal'
};

function readPasDraft(): PasSimDraft {
    const raw = localStorageRepository.get<Partial<PasSimDraft>>(STORAGE_KEYS.PAS_SIMULATOR);
    if (!raw || typeof raw !== 'object') return DEFAULT_DRAFT;
    return {
        ...DEFAULT_DRAFT,
        ...raw,
        p1: Array.isArray(raw.p1) && raw.p1.length === 3 ? raw.p1 : DEFAULT_DRAFT.p1,
        p2: Array.isArray(raw.p2) && raw.p2.length === 3 ? raw.p2 : DEFAULT_DRAFT.p2,
        red: Array.isArray(raw.red) && raw.red.length === 3 ? raw.red : DEFAULT_DRAFT.red
    };
}

function num(value: string): number {
    const parsed = Number(value.replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Estimativa didática a partir dos escores brutos P1 (~7,2%), P2 (~82,8%) e Redação (~10%).
 * Como o Cebraspe padroniza cada etapa pela média e desvio-padrão da coorte (AP oficial), esta
 * aproximação usa referências usuais de coorte e serve apenas como estimativa comparativa.
 */
function estimateApFromRaw(p1: string, p2: string, red: string): number {
    const ebP1 = Math.max(-10, Math.min(10, num(p1)));
    const ebP2 = Math.max(-40, Math.min(110, num(p2)));
    const ebR = Math.max(0, Math.min(10, num(red)));
    const zP1 = (ebP1 - 3.0) / 2.2;
    const zP2 = (ebP2 - 22.0) / 14.0;
    const zR = (ebR - 6.0) / 1.8;
    const ebp = 0.072 * zP1 + 0.828 * zP2 + 0.1 * zR;
    return Math.round(ebp * 22 * 1000) / 1000;
}

const QUOTA_CHOICES = [
    ['universal', 'Sistema Universal'],
    ['negros', 'Cotas para Negros'],
    ['ep_baixa_ppi', 'Escolas Públicas · Renda ≤ SM · PPIQ'],
    ['ep_baixa_nao_ppi', 'Escolas Públicas · Renda ≤ SM · Não PPIQ'],
    ['ep_alta_ppi', 'Escolas Públicas · Renda > SM · PPIQ'],
    ['ep_alta_nao_ppi', 'Escolas Públicas · Renda > SM · Não PPIQ']
] as const;

function PasSimulatorPage() {
    const { config, pasSimulator } = useAppConfig();
    const [draft, setDraft] = useState<PasSimDraft>(() => readPasDraft());
    const [courseSearch, setCourseSearch] = useState('');

    const update = (patch: Partial<PasSimDraft>) => {
        setDraft((prev) => {
            const next = { ...prev, ...patch };
            localStorageRepository.set(STORAGE_KEYS.PAS_SIMULATOR, next);
            return next;
        });
    };

    const coursesQuery = useQuery(
        coursesQueryOptions(courseSearch.trim().length >= 2 ? courseSearch.trim() : null, 1)
    );
    const indicatorsQuery = useQuery({
        ...courseIndicatorsQueryOptions(draft.courseId ?? 0),
        enabled: Boolean(draft.courseId && draft.courseId > 0)
    });

    if (!pasSimulator || !menuVisible(config, 'simulador_pas')) {
        return (
            <p className="text-sm text-muted-foreground">
                O simulador do PAS está desativado pela administração no momento.
            </p>
        );
    }

    const ap1 =
        draft.mode === 'argumentos'
            ? num(draft.ap1)
            : estimateApFromRaw(draft.p1[0], draft.p2[0], draft.red[0]);
    const ap2 =
        draft.mode === 'argumentos'
            ? num(draft.ap2)
            : estimateApFromRaw(draft.p1[1], draft.p2[1], draft.red[1]);
    const ap3 =
        draft.mode === 'argumentos'
            ? num(draft.ap3)
            : estimateApFromRaw(draft.p1[2], draft.p2[2], draft.red[2]);
    const argumentFinal = ap1 + 2 * ap2 + 3 * ap3;

    const pasHistory = indicatorsQuery.data?.pas_history ?? [];
    const selectedCourses = coursesQuery.data?.items ?? [];

    return (
        <div className="flex flex-col gap-4 pb-8">
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-xs ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-muted-foreground">
                    Simulação <strong>100% local neste aparelho</strong>: suas notas não são
                    enviadas ao servidor e podem ser zeradas a qualquer momento. Fórmula oficial
                    Cebraspe: <strong className="text-foreground">AF = AP1 + 2·AP2 + 3·AP3</strong>.
                </p>
            </Card>

            <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="tablist" aria-label="Modo de cálculo do PAS" className="flex gap-1.5">
                    <Button
                        type="button"
                        size="sm"
                        variant={draft.mode === 'argumentos' ? 'default' : 'outline'}
                        onClick={() => update({ mode: 'argumentos' })}
                    >
                        <Calculator className="size-3.5" aria-hidden="true" />
                        Argumentos (AP1, AP2, AP3)
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant={draft.mode === 'brutos' ? 'default' : 'outline'}
                        onClick={() => update({ mode: 'brutos' })}
                    >
                        Estimativa por acertos
                    </Button>
                </div>
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        localStorageRepository.remove(STORAGE_KEYS.PAS_SIMULATOR);
                        setDraft(DEFAULT_DRAFT);
                    }}
                >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    Limpar
                </Button>
            </div>

            {draft.mode === 'argumentos' ? (
                <Card className="flex flex-col gap-3 p-4">
                    <h2 className="text-sm font-semibold text-foreground">
                        Modo exato · Argumentos por etapa (Boletim Cebraspe)
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {(
                            [
                                ['AP1 (peso 1)', 'ap1', draft.ap1],
                                ['AP2 (peso 2)', 'ap2', draft.ap2],
                                ['AP3 (peso 3)', 'ap3', draft.ap3]
                            ] as const
                        ).map(([label, key, value]) => (
                            <label key={key} className="flex flex-col gap-1 text-xs">
                                <span className="font-medium text-foreground">{label}</span>
                                <Input
                                    type="number"
                                    step="0.001"
                                    value={value}
                                    onChange={(event) => update({ [key]: event.target.value })}
                                />
                            </label>
                        ))}
                    </div>
                </Card>
            ) : (
                <Card className="flex flex-col gap-3 p-4 text-xs">
                    <h2 className="text-sm font-semibold text-foreground">
                        Modo estimativa · Escores brutos (P1 ~7,2%, P2 ~82,8%, Redação ~10%)
                    </h2>
                    <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-950 dark:text-amber-100">
                        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            O argumento oficial do PAS depende da média e do desvio-padrão de cada
                            etapa divulgados pelo Cebraspe. Os valores abaixo geram uma estimativa
                            aproximada quando você ainda não tem o Boletim de Desempenho.
                        </span>
                    </p>
                    <div className="space-y-3">
                        {[0, 1, 2].map((stageIdx) => (
                            <div
                                key={stageIdx}
                                className="grid grid-cols-1 gap-2 rounded-xl border border-border p-3 sm:grid-cols-4 sm:items-end"
                            >
                                <div>
                                    <p className="font-semibold text-foreground">
                                        PAS {stageIdx + 1} (peso {stageIdx + 1})
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                        AP est.:{' '}
                                        {formatPasScore(
                                            stageIdx === 0 ? ap1 : stageIdx === 1 ? ap2 : ap3
                                        )}
                                    </p>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label htmlFor={`pas-p1-${stageIdx}`}>Parte I (LE)</label>
                                    <Input
                                        id={`pas-p1-${stageIdx}`}
                                        type="number"
                                        step="0.5"
                                        value={draft.p1[stageIdx]}
                                        onChange={(event) => {
                                            const copy: [string, string, string] = [...draft.p1];
                                            copy[stageIdx] = event.target.value;
                                            update({ p1: copy });
                                        }}
                                    />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label htmlFor={`pas-p2-${stageIdx}`}>Parte II (Conhec.)</label>
                                    <Input
                                        id={`pas-p2-${stageIdx}`}
                                        type="number"
                                        step="0.5"
                                        value={draft.p2[stageIdx]}
                                        onChange={(event) => {
                                            const copy: [string, string, string] = [...draft.p2];
                                            copy[stageIdx] = event.target.value;
                                            update({ p2: copy });
                                        }}
                                    />
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label htmlFor={`pas-red-${stageIdx}`}>Redação (0 a 10)</label>
                                    <Input
                                        id={`pas-red-${stageIdx}`}
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="10"
                                        value={draft.red[stageIdx]}
                                        onChange={(event) => {
                                            const copy: [string, string, string] = [...draft.red];
                                            copy[stageIdx] = event.target.value;
                                            update({ red: copy });
                                        }}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            <Card className="flex flex-row items-center justify-between gap-3 border-primary/30 bg-primary/5 p-4">
                <div>
                    <p className="text-xs font-medium text-muted-foreground">
                        Argumento Final {draft.mode === 'argumentos' ? 'calculado' : 'estimado'}
                    </p>
                    <p className="text-2xl font-bold text-primary tabular-nums">
                        {formatPasScore(argumentFinal)}
                    </p>
                </div>
                <Award className="size-8 shrink-0 text-primary/70" aria-hidden="true" />
            </Card>

            <Card className="flex flex-col gap-3 p-4 text-xs">
                <h2 className="text-sm font-semibold text-foreground">
                    Comparar com notas de corte reais da UnB
                </h2>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                        <label htmlFor="pas-course-search">Buscar curso</label>
                        <Input
                            id="pas-course-search"
                            type="search"
                            value={courseSearch}
                            onChange={(event) => setCourseSearch(event.target.value)}
                            placeholder="Ex.: Engenharia, Medicina, Direito"
                        />
                    </div>
                    <label className="flex flex-col gap-1">
                        <span>Curso selecionado</span>
                        <select
                            value={draft.courseId ? String(draft.courseId) : ''}
                            onChange={(event) => {
                                const val = Number(event.target.value);
                                update({ courseId: Number.isFinite(val) && val > 0 ? val : null });
                            }}
                            className="h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-foreground"
                        >
                            <option value="">Escolha um curso…</option>
                            {selectedCourses.map((course) => (
                                <option key={course.id} value={String(course.id)}>
                                    {titleCase(course.name)} (
                                    {course.shift ? titleCase(course.shift) : 'UnB'})
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
                <label className="flex flex-col gap-1">
                    <span>Modalidade / Sistema de concorrência</span>
                    <select
                        value={draft.quotaId}
                        onChange={(event) => update({ quotaId: event.target.value })}
                        className="h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-foreground"
                    >
                        {QUOTA_CHOICES.map(([id, label]) => (
                            <option key={id} value={id}>
                                {label}
                            </option>
                        ))}
                    </select>
                </label>

                {draft.courseId && indicatorsQuery.data && (
                    <ul className="divide-y divide-border rounded-xl border border-border">
                        {pasHistory.length === 0 ? (
                            <li className="p-3 text-muted-foreground">
                                Este curso não tem ciclos do PAS registrados no catálogo atual.
                            </li>
                        ) : (
                            pasHistory.map((entry) => {
                                const minRaw =
                                    draft.quotaId === 'universal'
                                        ? entry.minimo
                                        : entry.cotas?.[draft.quotaId]?.minimo;
                                const cutNum = minRaw != null ? Number(minRaw) : NaN;
                                const hasCut = Number.isFinite(cutNum);
                                const diff = hasCut ? argumentFinal - cutNum : null;
                                const neededAp3 = hasCut ? (cutNum - ap1 - 2 * ap2) / 3 : null;
                                return (
                                    <li
                                        key={entry.ciclo}
                                        className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="min-w-0">
                                            <p className="font-semibold text-foreground">
                                                PAS {entry.ciclo} · Corte {formatPasScore(minRaw)}
                                            </p>
                                            {neededAp3 !== null && (
                                                <p className="text-[11px] text-muted-foreground">
                                                    Para empatar mantendo AP1/AP2: AP3 mínimo de{' '}
                                                    <strong className="text-foreground tabular-nums">
                                                        {formatPasScore(neededAp3)}
                                                    </strong>
                                                </p>
                                            )}
                                        </div>
                                        {diff !== null && (
                                            <span
                                                className={cn(
                                                    'shrink-0 font-bold tabular-nums',
                                                    diff >= 0 ? 'text-primary' : 'text-destructive'
                                                )}
                                            >
                                                {diff >= 0 ? '+' : ''}
                                                {formatPasScore(diff)} pts
                                            </span>
                                        )}
                                    </li>
                                );
                            })
                        )}
                    </ul>
                )}
                <div className="flex flex-wrap gap-3 pt-1">
                    <a
                        href="https://www.cebraspe.org.br/pas-unb/publicacoes/"
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
                    >
                        Boletins oficiais do PAS (Cebraspe)
                        <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                    <a
                        href="https://saa.unb.br/formas-de-ingresso/"
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
                    >
                        Formas de ingresso (SAA/UnB)
                        <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                </div>
            </Card>
        </div>
    );
}
