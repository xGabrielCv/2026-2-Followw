import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';

import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { Disclosure } from '#/components/Disclosure';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { simulationClassrooms, simulationKey } from '#/lib/academic-simulation';
import { groupBySemester } from '#/lib/classroom-details';
import { forecastText, lockGraduation, pendingElectives } from '#/lib/graduation-plan';
import { currentRegularSemester } from '#/lib/offer';
import { titleCase } from '#/lib/profile';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { lockImpact, scenarios, type Range } from '#/lib/trancamento';
import { useAppConfig } from '#/queries/app-config';

const number = (value: number | null) =>
    value === null
        ? '—'
        : value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function signed(value: number | null, base: number | null) {
    if (value === null || base === null) return null;
    const diff = value - base;
    if (Math.abs(diff) < 0.005) return 'igual';
    return `${diff > 0 ? '+' : '−'}${Math.abs(diff).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const PASSING = new Set(['SS', 'MS', 'MM']);

function range(value: Range | null) {
    if (value === null) return '—';
    return value.max - value.min < 0.005
        ? number(value.max)
        : `${number(value.min)} a ${number(value.max)}`;
}

const fmt = (value: number) =>
    Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Tone = 'good' | 'bad' | null;

/** Cada ponta da faixa: verde se fica acima de trancar (ou igual), vermelho se fica abaixo. */
const side = (value: number, locked: number | null): Tone =>
    locked === null ? null : value >= locked - 0.005 ? 'good' : 'bad';

/** Quanto o cenário fica acima ou abaixo de trancar, em partes que levam a própria cor. */
function diffParts(
    value: Range | null,
    locked: number | null
): Array<{ text: string; tone: Tone }> {
    if (value === null || locked === null) return [];
    const low = value.min - locked;
    const high = value.max - locked;
    if (low >= -0.005) return [{ text: `até ${fmt(high)} acima de trancar`, tone: 'good' }];
    if (high <= 0.005)
        return [
            {
                text:
                    high === low || fmt(high) === fmt(low)
                        ? `${fmt(low)} abaixo de trancar`
                        : `de ${fmt(high)} a ${fmt(low)} abaixo de trancar`,
                tone: 'bad'
            }
        ];
    return [
        { text: `de ${fmt(low)} abaixo`, tone: 'bad' },
        { text: ' até ', tone: null },
        { text: `${fmt(high)} acima de trancar`, tone: 'good' }
    ];
}

const toneClass = (tone: Tone) =>
    tone === 'bad' ? 'text-destructive' : tone === 'good' ? 'text-success' : undefined;

function verdictText(verdict: ReturnType<typeof scenarios>['verdict'], breakEven: string | null) {
    if (verdict === 'sempre-tranca')
        return 'Trancar deixa o IRA mais alto do que qualquer menção: o IRA que você já tem é maior do que a matéria renderia.';
    if (verdict === 'tranca-se-pouco')
        return `Trancar protege o IRA se você achar que vai reprovar ou passar só raspando (até ${breakEven}). Se espera uma menção melhor, cursar até o fim rende mais.`;
    if (verdict === 'tranca-se-reprovar')
        return 'Se você acha que vai reprovar, trancar protege o IRA: a reprovação puxa a média para baixo e o trancamento não. Se acha que passa, cursar até o fim rende um IRA igual ou maior.';
    if (verdict === 'tranca-se-reprovar-feio')
        return `Trancar só protege o IRA se você terminar com ${breakEven === 'SR' ? 'SR' : `${breakEven} ou SR`}. Com uma menção melhor, cursar até o fim rende um IRA igual ou maior.`;
    return 'Com qualquer menção, cursar até o fim deixa o IRA igual ou mais alto do que trancar. Quanto ao IRA, trancar não compensa.';
}

function Scenario({
    title,
    note,
    value,
    locked,
    kind
}: {
    title: string;
    note: string;
    /** a faixa do cenário; ausente no cartão "Se você trancar" */
    value?: Range | null;
    locked: number | null;
    /** trancar (destaque), passar (neutro, só as pontas coloridas) ou reprovar (sempre vermelho) */
    kind: 'lock' | 'pass' | 'fail';
}) {
    const single = value ? value.max - value.min < 0.005 : true;
    const fail = kind === 'fail';
    const minTone: Tone = fail ? 'bad' : value ? side(value.min, locked) : null;
    const maxTone: Tone = fail ? 'bad' : value ? side(value.max, locked) : null;
    return (
        <div
            className={cn(
                'flex flex-col gap-0.5 rounded-xl p-3 ring-1 ring-foreground/8',
                kind === 'lock' && 'bg-primary/5 ring-primary/30',
                kind === 'pass' && 'bg-muted/50',
                fail && 'bg-destructive/5 ring-destructive/30'
            )}
        >
            <span className="text-xs text-muted-foreground">{title}</span>
            <span className="text-xl font-semibold tabular-nums">
                {kind === 'lock' || !value ? (
                    <span className="text-primary">{number(locked)}</span>
                ) : single ? (
                    <span className={toneClass(maxTone)}>{number(value.max)}</span>
                ) : (
                    <>
                        <span className={toneClass(minTone)}>{number(value.min)}</span>
                        <span className="text-muted-foreground"> a </span>
                        <span className={toneClass(maxTone)}>{number(value.max)}</span>
                    </>
                )}
            </span>
            <span className="text-xs text-muted-foreground">{note}</span>
            {kind !== 'lock' && value && (
                <span className="text-xs">
                    {diffParts(value, locked).map((part) => (
                        <span key={part.text} className={toneClass(fail ? 'bad' : part.tone)}>
                            {part.text}
                        </span>
                    ))}
                </span>
            )}
        </div>
    );
}

export function TrancamentoSection({
    classrooms,
    user
}: {
    classrooms: Classroom[];
    user: UserProfile;
}) {
    const current = currentRegularSemester(nowInBrasilia().date);
    const entry = user.entry_semester ?? null;
    const curriculum = useMemo(
        () =>
            user.curriculum_subject_codes?.length ? new Set(user.curriculum_subject_codes) : null,
        [user.curriculum_subject_codes]
    );
    const groups = useMemo(
        () => groupBySemester(simulationClassrooms(classrooms, entry, current)),
        [classrooms, entry, current]
    );
    const options = useMemo(
        () =>
            (groups.find(([semester]) => semester === current)?.[1] ?? []).filter(
                (item) => (item.subject.hours ?? 0) > 0
            ),
        [groups, current]
    );
    const { semesterLock } = useAppConfig();
    const [scope, setScope] = useState<'materias' | 'semestre'>('materias');
    const [chosen, setChosen] = useState<string[]>([]);
    const wholeSemester = semesterLock && scope === 'semestre';
    const lockedKeys = useMemo(
        () => new Set(wholeSemester ? options.map((item) => simulationKey(item)) : chosen),
        [wholeSemester, options, chosen]
    );
    // regra do trancamento geral: precisa de ao menos uma disciplina já aprovada no curso
    const hasApproval = classrooms.some((item) => {
        const finalGrade = item.status === 'concluido' ? item.grade : item.reported_grade;
        return finalGrade != null && PASSING.has(finalGrade);
    });
    const selected = options.filter((item) => lockedKeys.has(simulationKey(item)));
    const impact = useMemo(
        () => lockImpact(groups, entry, current, curriculum, lockedKeys),
        [groups, entry, current, curriculum, lockedKeys]
    );
    const data = useGraduationData();
    const graduation = useMemo(
        () =>
            data.planning && data.user && data.history && selected.length > 0
                ? lockGraduation(
                      data.planning.model,
                      data.planning.state,
                      selected.map((item) => item.subject.code),
                      current,
                      undefined,
                      pendingElectives(
                          data.user,
                          data.history,
                          data.planning.model,
                          new Set(selected.map((item) => item.subject.code))
                      )
                  )
                : null,
        [data.planning, data.user, data.history, selected, current]
    );

    const toggle = (key: string) =>
        setChosen((list) =>
            list.includes(key) ? list.filter((item) => item !== key) : [...list, key]
        );
    const iraScenarios = useMemo(() => scenarios(impact), [impact]);
    const mpScenarios = useMemo(() => scenarios(impact, 'mp'), [impact]);
    const hasIra = impact.locked.ira !== null || impact.byGrade.some((item) => item.ira !== null);

    return (
        <div className="flex flex-col gap-3">
            <p className="px-1 text-sm text-muted-foreground">
                Pensando em trancar uma matéria? Marque abaixo e compare: trancar tira a matéria da
                conta do IRA, enquanto continuar e reprovar derruba a média. É só uma simulação,
                calculada no seu aparelho.
            </p>
            {semesterLock && options.length > 0 && (
                <fieldset className="m-0 grid grid-cols-2 gap-2 border-0 p-0 sm:max-w-md">
                    <legend className="sr-only">O que trancar</legend>
                    <Button
                        type="button"
                        variant={scope === 'materias' ? 'default' : 'outline'}
                        aria-pressed={scope === 'materias'}
                        onClick={() => setScope('materias')}
                    >
                        Matérias
                    </Button>
                    <Button
                        type="button"
                        variant={scope === 'semestre' ? 'default' : 'outline'}
                        aria-pressed={scope === 'semestre'}
                        onClick={() => setScope('semestre')}
                    >
                        Semestre inteiro
                    </Button>
                </fieldset>
            )}
            {wholeSemester && (
                <Card size="sm" className="gap-1 px-4">
                    <h2 className="text-sm font-semibold">Trancamento geral do semestre</h2>
                    <p className="text-sm text-muted-foreground">
                        Todas as matérias do semestre atual ({options.length}) entram na simulação.
                        Pela regra da UnB, o pedido vale antes de passar de 75% do semestre, vale
                        por até dois semestres, seguidos ou não, e não tem impacto no IRA.
                    </p>
                    {!hasApproval && (
                        <p className="text-sm text-warning">
                            Pela regra, o trancamento geral exige ao menos uma disciplina já
                            aprovada no curso. Não encontramos aprovação no seu histórico carregado;
                            confirme no SIGAA.
                        </p>
                    )}
                </Card>
            )}
            {options.length === 0 ? (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Você não tem matérias no semestre atual para simular.
                </p>
            ) : wholeSemester ? null : (
                <Card size="sm" className="gap-1">
                    <h2 className="px-3 pt-1 text-sm font-semibold">Matérias para trancar</h2>
                    <ul className="divide-y divide-border px-3">
                        {options.map((item) => {
                            const key = simulationKey(item);
                            return (
                                <li key={key}>
                                    <label className="flex items-center gap-3 py-2.5 text-sm">
                                        <input
                                            type="checkbox"
                                            className="size-4 accent-primary"
                                            checked={lockedKeys.has(key)}
                                            onChange={() => toggle(key)}
                                        />
                                        <span className="min-w-0 flex-1 wrap-anywhere">
                                            {titleCase(item.subject.name)}
                                        </span>
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {item.subject.code} · {item.subject.hours}h
                                        </span>
                                    </label>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            )}

            {selected.length > 0 && (
                <>
                    <Card className="gap-3 px-4" aria-live="polite">
                        <h2 className="text-sm font-semibold">O que acontece com o seu IRA</h2>
                        {hasIra && iraScenarios ? (
                            <>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    <Scenario
                                        kind="lock"
                                        title="Se você trancar"
                                        locked={impact.locked.ira}
                                        note="a matéria sai da conta do IRA"
                                    />
                                    <Scenario
                                        kind="pass"
                                        title="Se continuar e passar"
                                        value={iraScenarios.pass}
                                        locked={impact.locked.ira}
                                        note="com MM, MS ou SS"
                                    />
                                    <Scenario
                                        kind="fail"
                                        title="Se continuar e reprovar"
                                        value={iraScenarios.fail}
                                        locked={impact.locked.ira}
                                        note="com MI, II ou SR"
                                    />
                                </div>
                                <p className="rounded-xl bg-primary/10 p-3 text-sm">
                                    {verdictText(iraScenarios.verdict, impact.iraBreakEven)}
                                </p>
                                {mpScenarios && impact.locked.mp !== null && (
                                    <p className="text-sm text-muted-foreground">
                                        <strong className="text-foreground">MP:</strong> trancando
                                        fica em {number(impact.locked.mp)}; passando, de{' '}
                                        {range(mpScenarios.pass)}; reprovando, de{' '}
                                        {range(mpScenarios.fail)}.
                                    </p>
                                )}
                                <Disclosure
                                    className="rounded-xl bg-muted/50 ring-0"
                                    summary="Ver menção por menção"
                                >
                                    <div className="mt-2 overflow-x-auto">
                                        <table className="w-full text-sm tabular-nums">
                                            <caption className="sr-only">
                                                IRA final em cada menção, comparado ao trancamento
                                            </caption>
                                            <thead>
                                                <tr className="text-left text-xs text-muted-foreground">
                                                    <th className="py-1 pr-2 font-medium">
                                                        Se a menção for
                                                    </th>
                                                    <th className="py-1 pr-2 font-medium">
                                                        Seu IRA fica
                                                    </th>
                                                    <th className="py-1 font-medium">
                                                        Comparado a trancar
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border">
                                                {impact.byGrade.map((row) => {
                                                    const diff = signed(row.ira, impact.locked.ira);
                                                    return (
                                                        <tr key={row.grade}>
                                                            <th
                                                                scope="row"
                                                                className="py-1.5 pr-2 text-left font-medium"
                                                            >
                                                                {row.grade}
                                                                <span className="ml-1 text-xs font-normal text-muted-foreground">
                                                                    {PASSING.has(row.grade)
                                                                        ? 'aprova'
                                                                        : 'reprova'}
                                                                </span>
                                                            </th>
                                                            <td className="py-1.5 pr-2">
                                                                {number(row.ira)}
                                                            </td>
                                                            <td
                                                                className={cn(
                                                                    'py-1.5',
                                                                    row.lockBetterIra
                                                                        ? 'font-medium text-success'
                                                                        : 'text-muted-foreground'
                                                                )}
                                                            >
                                                                {row.lockBetterIra
                                                                    ? `trancar é melhor (${diff})`
                                                                    : diff === 'igual'
                                                                      ? 'dá no mesmo'
                                                                      : 'cursar é melhor'}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </Disclosure>
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Ainda não há menções anteriores para calcular o IRA. Trancar não
                                entra no cálculo.
                            </p>
                        )}
                    </Card>

                    <Card className="gap-2 px-4" aria-live="polite">
                        <h2 className="text-sm font-semibold">Impacto na formatura</h2>
                        {graduation ? (
                            <>
                                {graduation.inFlow.length > 0 && (
                                    <p className="text-sm">
                                        {graduation.inFlow
                                            .map((item) => titleCase(item.name))
                                            .join(', ')}{' '}
                                        {graduation.inFlow.length === 1
                                            ? 'é obrigatória'
                                            : 'são obrigatórias'}{' '}
                                        no seu fluxo e volta
                                        {graduation.inFlow.length === 1 ? '' : 'm'} para a lista de
                                        pendentes: {graduation.extraHours.toLocaleString('pt-BR')}h
                                        de obrigatórias a mais.
                                    </p>
                                )}
                                {graduation.outside.length > 0 && (
                                    <p className="text-sm">
                                        {graduation.outside.join(', ')}{' '}
                                        {graduation.outside.length === 1
                                            ? 'não é obrigatória'
                                            : 'não são obrigatórias'}{' '}
                                        no seu fluxo.
                                        {graduation.extraOptional > 0 &&
                                            ` Voltam a faltar ${graduation.extraOptional.toLocaleString('pt-BR')}h de optativas.`}
                                    </p>
                                )}
                                <p className="text-sm">
                                    {graduation.extraSemesters > 0
                                        ? `A previsão sai de ${forecastText(graduation.before, 'agora')} para ${forecastText(graduation.after)}, ${graduation.extraSemesters === 1 ? '1 semestre a mais' : `${graduation.extraSemesters} semestres a mais`}.`
                                        : 'No ritmo normal, a previsão de formatura não muda.'}
                                </p>
                            </>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                {data.status === 'loading'
                                    ? 'Carregando o fluxo do seu curso...'
                                    : 'Não foi possível carregar o fluxo do curso para estimar a formatura.'}
                            </p>
                        )}
                    </Card>
                </>
            )}

            <Disclosure summaryClassName="font-semibold" summary="Regras do trancamento na UnB">
                <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted-foreground">
                    <li>
                        <strong className="text-foreground">Trancar uma disciplina:</strong> deve
                        ser pedido antes de passar de 50% do semestre e é concedido automaticamente.
                        Você não pode trancar todas as disciplinas ao mesmo tempo: uma precisa
                        continuar.
                    </li>
                    <li>
                        <strong className="text-foreground">Trancar o semestre inteiro:</strong>{' '}
                        deve ser pedido antes de passar de 75% do semestre, sem impacto no IRA, por
                        até dois semestres, seguidos ou não. Exige ao menos uma disciplina já
                        aprovada no curso.
                    </li>
                    <li>
                        <strong className="text-foreground">Trancamento justificado</strong> (saúde,
                        luto, estudos no exterior, entre outros): precisa de comprovação e não tem
                        impacto no IRA.
                    </li>
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                    Fonte: Resolução CEPE 93/2018. Esta simulação considera que a disciplina
                    trancada não entra na conta do IRA; confirme a conta no SIGAA. Prazos exatos
                    estão no calendário acadêmico, no{' '}
                    <Link to="/mural-unb" className="font-semibold text-primary">
                        Mural UnB
                    </Link>
                    .
                </p>
            </Disclosure>
        </div>
    );
}
