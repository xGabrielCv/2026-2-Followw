import { useQuery } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { Category, Outcome, Scenario } from '#/lib/integralization-simulation';
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { FreeCreditsEstimator } from '#/components/graduation/FreeCreditsEstimator';
import { GraduationEstimateNotice } from '#/components/graduation/GraduationNotice';
import { MatrixSelector } from '#/components/graduation/MatrixSelector';
import { NumberInput } from '#/components/NumberInput';
import { IntegralizationNotice } from '#/components/profile/IntegralizationNotice';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '#/components/ui/select';
import {
    buildCompletedMap,
    estimatedProgressBreakdown,
    matrixSubjectCategory
} from '#/lib/curriculum/progress';
import { shownPercent } from '#/lib/integralization';
import { integralizationSubjects, simulateIntegralization } from '#/lib/integralization-simulation';
import { nextRegularSemester } from '#/lib/offer';
import { titleCase } from '#/lib/profile';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { useCompletedSubjects, useUpdateSettings, useUserSettings } from '#/queries/settings';

const outcomes: Record<Outcome, string> = {
    pending: 'Sem resultado simulado',
    approved: 'Aprovado',
    failed: 'Reprovado',
    withdrawn: 'Trancado'
};
const categories: Record<Category, string> = {
    mandatory: 'Obrigatória',
    optional: 'Optativa',
    complementary: 'Complementar',
    free: 'Módulo livre',
    unknown: 'Categoria não informada'
};
const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const hours = new Intl.NumberFormat('pt-BR');
const EXTRA_PRESETS = [0, 30, 60, 90, 120] as const;

export function IntegralizationSimulator({
    user,
    classrooms,
    semester,
    onBack
}: {
    user: UserProfile;
    classrooms: Classroom[];
    semester: string;
    onBack: () => void;
}) {
    const [overrides, setOverrides] = useState<Record<string, Partial<Scenario[string]>>>({});
    const [extraOptional, setExtraOptional] = useState(0);
    const [extraComplementary, setExtraComplementary] = useState(0);
    const courseId = user.course?.id ?? 0;
    const entrySemester = user.entry_semester ?? '';
    const hasCurriculum = Boolean(courseId && entrySemester);
    const { curriculumMatrixId } = useUserSettings();
    const updateSettings = useUpdateSettings();
    const { codes } = useCompletedSubjects();

    const automatic = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester, undefined, user.workload?.total),
        enabled: hasCurriculum
    });
    const selectedId = automatic.data?.alternatives?.some(
        (option) => option.sigaa_id === curriculumMatrixId
    )
        ? curriculumMatrixId
        : undefined;
    const alternate = useQuery({
        ...curriculumQueryOptions(courseId, entrySemester, selectedId, user.workload?.total),
        enabled: hasCurriculum && selectedId !== undefined
    });
    const activeMatrix = selectedId !== undefined ? alternate.data : automatic.data;

    const {
        user: effectiveUser,
        freeLeft,
        byMatrix
    } = useMemo(() => {
        const official = { user, freeLeft: undefined, byMatrix: false };
        // sem as horas do SIGAA, vale a mesma estimativa do planejamento de formatura
        if (!activeMatrix || (selectedId === undefined && user.workload)) return official;
        const estimated = estimatedProgressBreakdown(
            activeMatrix,
            buildCompletedMap(classrooms, codes)
        );
        if (!estimated) return official;
        const limit = activeMatrix.elective_max_workload;
        return {
            byMatrix: true,
            // na matriz alternativa, o que já ocupou o módulo livre é o que a estimativa contou
            freeLeft: limit == null ? null : Math.max(0, limit - estimated.done.free),
            user: {
                ...user,
                workload: {
                    total: estimated.total,
                    pending_mandatory: estimated.pending.mandatory,
                    pending_optional: estimated.pending.optional,
                    pending_complementary: estimated.pending.complementary,
                    mandatory: estimated.required.mandatory,
                    optional: estimated.required.optional,
                    complementary: estimated.required.complementary
                },
                elective_max_workload: limit ?? user.elective_max_workload,
                // o percentual que o SIGAA exibe é o da matriz da pessoa, não o da escolhida aqui
                integralization: selectedId === undefined ? user.integralization : null
            }
        };
    }, [user, activeMatrix, selectedId, classrooms, codes]);

    const items = integralizationSubjects(classrooms, semester);
    const choice = (item: Classroom): Scenario[string] => ({
        outcome: 'approved',
        category:
            matrixSubjectCategory(activeMatrix, item.subject.code) ??
            item.subject.kind ??
            'unknown',
        ...overrides[item.subject.code]
    });
    const result = simulateIntegralization(
        effectiveUser,
        items,
        Object.fromEntries(items.map((item) => [item.subject.code, choice(item)])),
        classrooms,
        { optional: extraOptional, complementary: extraComplementary },
        freeLeft
    );
    const approveAll = () =>
        setOverrides((previous) =>
            Object.fromEntries(
                Object.entries(previous).map(([code, { category }]) => [code, { category }])
            )
        );
    const clearAll = () => {
        setOverrides({});
        setExtraOptional(0);
        setExtraComplementary(0);
    };

    const categoryRows = result
        ? [
              {
                  label: 'Obrigatórias pendentes',
                  before: result.pendingBefore.mandatory,
                  after: result.pendingAfter.mandatory
              },
              {
                  label: 'Optativas pendentes',
                  before: result.pendingBefore.optional,
                  after: result.pendingAfter.optional
              },
              {
                  label: 'Complementares pendentes',
                  before: result.pendingBefore.complementary,
                  after: result.pendingAfter.complementary
              },
              {
                  label: 'Total pendente',
                  before: result.pendingBefore.total,
                  after: result.pendingAfter.total,
                  bold: true
              }
          ]
        : [];

    return (
        <div className="my-4 flex flex-col gap-4">
            <IntegralizationNotice onBack={onBack} />
            <Button variant="ghost" className="self-start" onClick={onBack}>
                Voltar ao simulador de IRA e MP
            </Button>
            <h2 className="text-lg font-semibold">Simular integralização futura</h2>
            <p className="text-sm text-muted-foreground">
                Simule os resultados de {semester} para o início de {nextRegularSemester(semester)}.
                A projeção usa sua carga horária total e as pendências por categoria da matriz.
                {byMatrix && ' As horas são estimadas pela matriz e pelo seu histórico.'}
            </p>
            <GraduationEstimateNotice className="border-info/40 bg-info/10">
                <strong>Ferramenta de estimativa.</strong> No fim do semestre, horas de disciplinas
                já concluídas podem ainda estar pendentes no SIGAA. O percentual oficial pode
                aparecer em número inteiro.
            </GraduationEstimateNotice>
            {automatic.data && activeMatrix && (
                <MatrixSelector
                    automatic={automatic.data}
                    active={activeMatrix}
                    matrixId={selectedId}
                    onChange={(next) =>
                        updateSettings.mutate({ body: { curriculumMatrixId: next } })
                    }
                />
            )}
            <Card className="gap-3 px-4">
                {result ? (
                    <div aria-live="polite" className="flex flex-col gap-3">
                        <dl className="grid grid-cols-2 gap-4">
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    Integralização atual
                                </dt>
                                <dd className="text-2xl font-semibold text-info tabular-nums">
                                    {percent.format(shownPercent(result.current))}%
                                </dd>
                                <dd className="text-xs text-muted-foreground tabular-nums">
                                    {hours.format(result.completedBefore)}h de{' '}
                                    {hours.format(result.total)}h
                                    {result.official !== null &&
                                        ` · SIGAA exibe ${result.official}%`}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">
                                    Integralização futura
                                </dt>
                                <dd className="text-2xl font-semibold text-success tabular-nums">
                                    {percent.format(shownPercent(result.future))}%
                                </dd>
                                <dd className="text-xs text-muted-foreground tabular-nums">
                                    {hours.format(result.completedAfter)}h de{' '}
                                    {hours.format(result.total)}h
                                    {!byMatrix && ` · SIGAA estimado: ${result.officialFuture}%`}
                                </dd>
                            </div>
                        </dl>
                        <p className="text-sm">
                            {result.added}h adicionais aproveitáveis (~
                            {Math.round(result.added / 15)} créditos) de{' '}
                            {hours.format(result.total)}
                            h exigidas.
                        </p>
                        {effectiveUser.elective_max_workload != null && (
                            <p className="text-xs text-muted-foreground">
                                Teto de módulo livre da matriz considerada:{' '}
                                {hours.format(effectiveUser.elective_max_workload)}h (~
                                {Math.round(effectiveUser.elective_max_workload / 15)} créditos).
                            </p>
                        )}
                        <dl className="divide-y divide-border rounded-lg border border-border px-3 text-xs">
                            {categoryRows.map((row) => (
                                <div
                                    key={row.label}
                                    className="flex items-baseline justify-between gap-2 py-2"
                                >
                                    <dt
                                        className={
                                            row.bold
                                                ? 'font-semibold text-foreground'
                                                : 'text-muted-foreground'
                                        }
                                    >
                                        {row.label}
                                    </dt>
                                    <dd className="font-medium tabular-nums">
                                        {hours.format(row.before)}h → {hours.format(row.after)}h
                                    </dd>
                                </div>
                            ))}
                        </dl>
                        {result.uncertain.length > 0 && (
                            <output className="text-sm text-warning">
                                Sem carga ou categoria confirmada: {result.uncertain.join('; ')}.
                                Essas disciplinas não entraram no cálculo.
                            </output>
                        )}
                    </div>
                ) : (
                    <output>
                        O SIGAA não informou uma carga total e pendências válidas para calcular esta
                        projeção.
                    </output>
                )}
                <p className="text-xs text-muted-foreground">
                    Estimativa, não atualização oficial. Reprovação, trancamento e resultado
                    indefinido não acrescentam horas. Horas são limitadas às pendências de cada
                    categoria; módulo livre conta como optativa só até o teto de eletivas da matriz.
                    Confira equivalências e aproveitamentos no SIGAA.
                </p>
            </Card>
            <section
                aria-label="Resultados simulados para integralização"
                className="flex flex-col gap-3"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">Semestre atual · {semester}</h3>
                    {items.length > 0 && (
                        <Button type="button" variant="outline" size="sm" onClick={approveAll}>
                            <CheckCheck className="size-4" aria-hidden="true" />
                            Aprovar todas em curso
                        </Button>
                    )}
                </div>
                {items.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                        A simulação parte da aprovação nas disciplinas em curso. Você pode ajustar o
                        resultado e a categoria de cada uma.
                    </p>
                )}
                {items.length === 0 && (
                    <p className="text-muted-foreground">
                        Nenhuma disciplina em curso neste semestre.
                    </p>
                )}
                {items.map((item) => {
                    const current = choice(item);
                    const update = (patch: Partial<Scenario[string]>) =>
                        setOverrides((previous) => ({
                            ...previous,
                            [item.subject.code]: { ...previous[item.subject.code], ...patch }
                        }));
                    const name = titleCase(item.subject.name);
                    return (
                        <Card key={item.subject.code} className="gap-3 px-4">
                            <div>
                                <h4 className="font-medium">{name}</h4>
                                <p className="text-xs text-muted-foreground">
                                    {item.subject.code} ·{' '}
                                    {item.subject.hours == null
                                        ? 'Carga não informada'
                                        : `${item.subject.hours}h`}
                                </p>
                            </div>
                            <div className="grid grid-cols-1 gap-3 desk:grid-cols-2">
                                <div className="flex flex-col gap-1">
                                    <label htmlFor={`outcome-${item.subject.code}`}>
                                        Resultado
                                    </label>
                                    <Select
                                        value={current.outcome}
                                        items={outcomes}
                                        onValueChange={(value) => {
                                            if (value) update({ outcome: value });
                                        }}
                                    >
                                        <SelectTrigger
                                            id={`outcome-${item.subject.code}`}
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(outcomes).map(([value, label]) => (
                                                <SelectItem key={value} value={value}>
                                                    {label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <label htmlFor={`category-${item.subject.code}`}>
                                        Categoria para a simulação
                                    </label>
                                    <Select
                                        value={current.category}
                                        items={categories}
                                        onValueChange={(value) => {
                                            if (value) update({ category: value });
                                        }}
                                    >
                                        <SelectTrigger
                                            id={`category-${item.subject.code}`}
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {Object.entries(categories).map(([value, label]) => (
                                                <SelectItem key={value} value={value}>
                                                    {label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        </Card>
                    );
                })}
            </section>
            <section
                aria-labelledby="integralization-extra-hours"
                className="flex flex-col gap-3 border-t border-border pt-4"
            >
                <h3 id="integralization-extra-hours" className="text-sm font-semibold">
                    Simular aproveitamentos e horas extras
                </h3>
                <Card className="gap-3 px-4">
                    <p className="text-xs text-muted-foreground">
                        Adicione horas previstas de extensão, certificados externos ou próximas
                        disciplinas para testar o impacto nas pendências.
                    </p>
                    <div className="grid grid-cols-1 gap-3 desk:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor="extra-optional-hours" className="text-xs font-medium">
                                Horas extras como optativa (h)
                            </label>
                            <NumberInput
                                id="extra-optional-hours"
                                max={1200}
                                step={15}
                                empty={0}
                                value={extraOptional}
                                onValue={setExtraOptional}
                            />
                            <div className="flex flex-wrap gap-1">
                                {EXTRA_PRESETS.map((preset) => (
                                    <Button
                                        key={preset}
                                        type="button"
                                        variant={extraOptional === preset ? 'secondary' : 'ghost'}
                                        size="sm"
                                        onClick={() => setExtraOptional(preset)}
                                    >
                                        {preset === 0 ? '0h' : `+${preset}h`}
                                    </Button>
                                ))}
                            </div>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="extra-complementary-hours"
                                className="text-xs font-medium"
                            >
                                Horas extras complementares (h)
                            </label>
                            <NumberInput
                                id="extra-complementary-hours"
                                max={600}
                                step={15}
                                empty={0}
                                value={extraComplementary}
                                onValue={setExtraComplementary}
                            />
                            <div className="flex flex-wrap gap-1">
                                {EXTRA_PRESETS.map((preset) => (
                                    <Button
                                        key={preset}
                                        type="button"
                                        variant={
                                            extraComplementary === preset ? 'secondary' : 'ghost'
                                        }
                                        size="sm"
                                        onClick={() => setExtraComplementary(preset)}
                                    >
                                        {preset === 0 ? '0h' : `+${preset}h`}
                                    </Button>
                                ))}
                            </div>
                        </div>
                    </div>
                </Card>
            </section>
            <section
                aria-labelledby="integralization-free-module"
                className="flex flex-col gap-3 border-t border-border pt-4"
            >
                <h3 id="integralization-free-module" className="text-sm font-semibold">
                    Simular módulo livre
                </h3>
                <FreeCreditsEstimator
                    pendingOptionalHours={effectiveUser.workload?.pending_optional}
                    pendingComplementaryHours={effectiveUser.workload?.pending_complementary}
                />
            </section>
            <Button variant="outline" className="self-start" onClick={clearAll}>
                Restaurar resultados e horas extras
            </Button>
            <p className="text-xs text-muted-foreground">
                Esta simulação vive só nesta tela e é descartada ao sair. Não altera suas menções de
                IRA/MP, seu histórico ou os dados no servidor.
            </p>
        </div>
    );
}
