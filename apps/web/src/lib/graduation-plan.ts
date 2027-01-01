import type { AcademicState, CurriculumModel, FlowSubject, StateOf } from '#/lib/curriculum/types';
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import {
    planGraduation,
    SCENARIOS,
    type GraduationPlan,
    type Scenario
} from '#/lib/curriculum/graduation';
import { doneSoFar, requirementMet, withinReach } from '#/lib/curriculum/relations';
import { possibleGroups, projectedSemester } from '#/lib/curriculum/statistics';
import { projectedCategoryHours } from '#/lib/profile';
import { covered, effectiveEquivalences } from '#/queries/subjects';

export { SCENARIOS };

export interface Forecast {
    semesters: number;
    /** Último semestre letivo, contando a partir do semestre em andamento. */
    lastSemester: string | null;
    /** obrigatórias que faltam */
    subjects: number;
    hours: number;
    /** horas de optativas que faltam, já dentro dos semestres acima */
    optional: number;
    /** optativas que nem cabem nos semestres simulados: a data também vira um mínimo */
    optionalLeft: number;
    /** Obrigatórias que o plano não conseguiu encaixar: com alguma, a data é só um mínimo. */
    blocked: GraduationPlan['blocked'];
}

/** Previsão de formatura: o semestre em que o plano termina (o semestre atual conta como já cursado). */
export function forecast(plan: GraduationPlan, current: string): Forecast {
    return {
        semesters: plan.remainingSemesters,
        lastSemester:
            plan.remainingSemesters > 0
                ? projectedSemester(current, plan.remainingSemesters)
                : null,
        subjects: plan.remainingSubjects,
        hours: plan.remainingHours,
        optional: plan.optionalHours,
        optionalLeft: plan.optionalLeft,
        blocked: plan.blocked
    };
}

/** Obrigatórias e optativas que faltam, em horas. */
export const totalHours = (plan: GraduationPlan) => plan.remainingHours + plan.optionalHours;

/** Horas de um semestre do plano, com as optativas. */
export const termHours = (term: GraduationPlan['terms'][number]) =>
    term.hours + term.optional.hours;

/** Matérias de um semestre do plano: as que passam, as que reprovam e as optativas. */
export const termSubjects = (term: GraduationPlan['terms'][number]) =>
    term.subjects.length + term.failed.length + term.optional.subjects;

/**
 * Horas de optativas que faltam depois do semestre em andamento. O SIGAA só abate a optativa quando
 * ela termina, então as que estão em curso saem aqui, menos as `dropped` (trancadas). A que cobre uma
 * obrigatória do fluxo conta lá, não aqui. Sem as horas do SIGAA, não há o que contar.
 */
export function pendingElectives(
    user: Pick<UserProfile, 'workload' | 'elective_max_workload'>,
    history: readonly Classroom[],
    model: CurriculumModel,
    dropped: ReadonlySet<string> = new Set()
): number | undefined {
    if (!user.workload) return undefined;
    const running = projectedCategoryHours(
        history.filter(
            ({ current, subject: { code } }) =>
                !current ||
                (!dropped.has(code) && !model.subjects.some((subject) => counts(subject, code)))
        ),
        user.elective_max_workload ?? null
    );
    return Math.max(0, user.workload.pending_optional - running.optional);
}

/** O mesmo estado, com outras horas de optativas por cursar. */
export const withElectives = (state: StateOf, optional: number | undefined): StateOf =>
    Object.assign((subject: FlowSubject) => state(subject), {
        approved: state.approved,
        taken: state.taken,
        optional
    });

/** A previsão em texto curto. Se alguma matéria ficou fora do plano, a data vira "ou depois". */
export function forecastText(
    {
        lastSemester,
        blocked,
        optionalLeft
    }: Pick<Forecast, 'lastSemester' | 'blocked'> & Partial<Pick<Forecast, 'optionalLeft'>>,
    empty = 'sem pendências'
): string {
    if (blocked.length === 0 && !optionalLeft) return lastSemester ?? empty;
    return lastSemester ? `${lastSemester} ou depois` : 'sem previsão';
}

/** Os ritmos do "e se eu mudar?": dois nomes para as mesmas horas seriam a mesma linha repetida. */
export function paceOptions(average: number): { label: string; hours: number }[] {
    const current = { label: 'Seu ritmo atual', hours: average };
    const options = [
        { label: 'Metade do seu ritmo', hours: Math.round(average / 2) },
        { label: 'Um pouco menos (−1 matéria)', hours: Math.max(30, average - 60) },
        current,
        { label: 'Um pouco mais (+1 matéria)', hours: average + 60 },
        { label: 'Dobro do seu ritmo', hours: average * 2 }
    ];
    return options.filter(
        (option, index) =>
            option === current ||
            (option.hours !== average &&
                options.findIndex(({ hours }) => hours === option.hours) === index)
    );
}

/**
 * Formar mantendo uma média de horas por semestre. A média não é um teto: uma matéria maior do que
 * ela cabe num semestre e pesa no outro, então vale a carga que falta dividida pela média, sem
 * terminar antes do que a cadeia de pré-requisitos permite.
 */
export function averagePace(
    model: CurriculumModel,
    state: StateOf,
    average: number,
    current: string
): Forecast {
    const plan = planGraduation(model, state, { maxSubjects: 12, maxHours: null, failures: [] });
    // a média conta tudo em que a pessoa passou, então o que falta inclui as optativas
    const byHours = average > 0 ? Math.ceil(totalHours(plan) / average) : 0;
    const semesters = Math.max(plan.remainingSemesters, byHours);
    return {
        ...forecast(plan, current),
        semesters,
        lastSemester: semesters > 0 ? projectedSemester(current, semesters) : null
    };
}

/** O cenário mais rápido: o máximo de matérias permitido, limitado à carga máxima do semestre. */
export function fastestScenario(maxHours: number | null | undefined): Scenario {
    return { maxSubjects: 10, maxHours: maxHours && maxHours > 0 ? maxHours : null, failures: [] };
}

export function planFor(model: CurriculumModel, state: StateOf, scenario: Scenario) {
    return planGraduation(model, state, scenario);
}

export interface RequirementGroup {
    codes: Array<{ code: string; name: string; done: boolean }>;
    met: boolean;
}

export interface SubjectStatus {
    subject: FlowSubject;
    state: AcademicState;
    prerequisites: RequirementGroup[];
    corequisites: RequirementGroup[];
    /** Algum grupo de pré-requisitos inteiro cumprido, ou nenhum exigido. */
    canTake: boolean;
    unlocks: FlowSubject[];
}

const isDone = (model: CurriculumModel, state: StateOf, required: string) => {
    const { done, taken } = doneSoFar(model, state);
    return requirementMet(model.outside, required, done, taken);
};

/** Tudo o que o assistente precisa saber sobre uma matéria do fluxo. */
export function subjectStatus(
    model: CurriculumModel,
    state: StateOf,
    code: string
): SubjectStatus | null {
    const subject = model.byCode.get(code);
    if (!subject) return null;
    const groups = (list: FlowSubject['prerequisites']): RequirementGroup[] =>
        (list ?? [])
            .filter((group) => group.length > 0)
            .map((group) => {
                const codes = group.map((requirement) => {
                    const target = model.byCode.get(requirement.code);
                    return {
                        code: requirement.code,
                        name: target?.name ?? requirement.subject?.name ?? requirement.code,
                        done: isDone(model, state, requirement.code)
                    };
                });
                return { codes, met: codes.every((item) => item.done) };
            });
    const prerequisites = groups(subject.prerequisites);
    return {
        subject,
        state: state(subject),
        prerequisites,
        corequisites: groups(subject.corequisites),
        canTake: prerequisites.length === 0 || prerequisites.some((group) => group.met),
        unlocks: model.unlocks.get(code) ?? []
    };
}

/** Matérias ainda não feitas cujo pré-requisito já está cumprido. */
export function availableNow(model: CurriculumModel, state: StateOf): FlowSubject[] {
    return model.subjects
        .filter((subject) => {
            const current = state(subject);
            return current !== 'completed' && current !== 'enrolled';
        })
        .filter((subject) => subjectStatus(model, state, subject.code)?.canTake)
        .toSorted((a, b) => a.period - b.period || a.name.localeCompare(b.name));
}

export interface Requirement {
    id: 'mandatory' | 'optional' | 'complementary';
    label: string;
    /** Carga exigida pela matriz na categoria. */
    required: number | null;
    /** Carga já integralizada na categoria (`exigidas - pendentes`). */
    completed: number | null;
    pending: number;
}

/** Horas por grupo (obrigatórias, optativas, complementares), calculadas a partir da matriz e do SIGAA. */
export function requirements(workload: UserProfile['workload']): Requirement[] {
    if (!workload) return [];
    const entry = (
        id: Requirement['id'],
        label: string,
        required: number | null | undefined,
        pending: number
    ): Requirement => ({
        id,
        label,
        required: required ?? null,
        completed: required != null ? Math.max(0, required - pending) : null,
        pending
    });
    return [
        entry('mandatory', 'Obrigatórias', workload.mandatory, workload.pending_mandatory),
        entry('optional', 'Optativas', workload.optional, workload.pending_optional),
        entry(
            'complementary',
            'Complementares',
            workload.complementary,
            workload.pending_complementary
        )
    ];
}

export type ChecklistAuto = 'mandatory' | 'optional' | 'complementary';

export interface ChecklistItem {
    id: string;
    label: string;
    /** preenchido sozinho pelas horas do SIGAA, sem marcar à mão */
    auto?: ChecklistAuto;
}

export interface ChecklistGroup {
    id: string;
    title: string;
    hint?: string;
    items: ChecklistItem[];
}

/** Lembretes gerais; cada curso tem as suas exigências, por isso nada aqui afirma uma regra. */
export const CHECKLIST: ChecklistGroup[] = [
    {
        id: 'horas',
        title: 'Horas e disciplinas',
        items: [
            { id: 'obrigatorias', label: 'Todas as obrigatórias concluídas', auto: 'mandatory' },
            { id: 'optativas', label: 'Horas de optativas completas', auto: 'optional' },
            {
                id: 'complementares',
                label: 'Horas de atividades complementares completas',
                auto: 'complementary'
            },
            { id: 'historico', label: 'Histórico conferido no SIGAA, sem pendências a corrigir' },
            { id: 'validacao', label: 'Atividades complementares enviadas para validação' }
        ]
    },
    {
        id: 'curso',
        title: 'Estágio e trabalho final',
        hint: 'Só vale se o seu curso exigir.',
        items: [
            { id: 'estagio', label: 'Estágio obrigatório cumprido' },
            { id: 'relatorio', label: 'Relatório de estágio entregue e aprovado' },
            { id: 'tcc', label: 'Trabalho de conclusão de curso defendido e aprovado' },
            { id: 'tcc-final', label: 'Versão final do trabalho entregue, como o curso pedir' }
        ]
    },
    {
        id: 'pendencias',
        title: 'Pendências',
        items: [
            { id: 'biblioteca', label: 'Sem pendências na biblioteca (livros devolvidos)' },
            { id: 'enade', label: 'Situação regular no ENADE, se você foi convocado' },
            { id: 'dados', label: 'Dados pessoais e documentos atualizados na secretaria' }
        ]
    },
    {
        id: 'colacao',
        title: 'Colação de grau e diploma',
        items: [
            { id: 'prazo', label: 'Prazo da solicitação de colação de grau anotado no calendário' },
            { id: 'solicitacao', label: 'Colação de grau solicitada' },
            { id: 'diploma', label: 'Nome e dados para o diploma conferidos' },
            { id: 'retirada', label: 'Diploma ou certificado de conclusão retirado' }
        ]
    }
];

export interface LockGraduation {
    before: Forecast;
    after: Forecast;
    extraSemesters: number;
    extraHours: number;
    /** horas de optativas que voltam a faltar */
    extraOptional: number;
    /** trancadas que fazem parte do fluxo obrigatório (refazer atrasa o plano) */
    inFlow: FlowSubject[];
    /** trancadas fora do fluxo obrigatório (optativas e módulo livre) */
    outside: string[];
}

/** O código é o da matéria ou entra em alguma equivalência dela? */
const counts = (subject: FlowSubject, code: string) =>
    subject.code === code ||
    effectiveEquivalences(subject).some((group) => group.some((item) => item.code === code));

/**
 * O que trancar muda na formatura: a obrigatória trancada volta para a lista de pendentes e entra de
 * novo no plano, e a optativa volta a faltar nas horas.
 */
export function lockGraduation(
    model: CurriculumModel,
    state: StateOf,
    codes: readonly string[],
    current: string,
    scenario: Scenario = SCENARIOS[1].scenario,
    /** optativas que passam a faltar sem as trancadas (`pendingElectives`) */
    optional: number | undefined = state.optional
): LockGraduation {
    const base = planGraduation(model, state, scenario);
    // a obrigatória trancada não conta como cursada: sai do "em curso" e volta ao plano. Vale também
    // para a turma equivalente, que cobre a obrigatória com outro código.
    const dropped = new Set(codes);
    const taken = new Set(
        [...(state.taken ?? [])].filter((code) => !dropped.has(code) || state.approved?.has(code))
    );
    const inFlow = model.subjects.filter(
        (subject) =>
            state(subject) === 'enrolled' &&
            (state.taken ? !covered(taken, subject) : dropped.has(subject.code))
    );
    const afterState: StateOf = Object.assign(
        (subject: FlowSubject) =>
            inFlow.includes(subject) ? ('pending' as const) : state(subject),
        { approved: state.approved, taken, optional }
    );
    const after = planGraduation(model, afterState, scenario);
    return {
        before: forecast(base, current),
        after: forecast(after, current),
        extraSemesters: after.remainingSemesters - base.remainingSemesters,
        extraHours: after.remainingHours - base.remainingHours,
        extraOptional: after.optionalHours - base.optionalHours,
        inFlow,
        outside: codes.filter(
            (code) => !model.byCode.has(code) && !inFlow.some((subject) => counts(subject, code))
        )
    };
}

/** Quantas matérias ficam fora do plano em qualquer ritmo, por falta de dado ou de pré-requisito. */
const alwaysBlocked = (model: CurriculumModel, state: StateOf) =>
    planGraduation(model, state, { maxSubjects: 99, maxHours: null, failures: [] }).blocked.length;

/**
 * Terminar em até `semesters` semestres: o menor número de matérias por semestre que dá conta. Um
 * ritmo que deixa matéria de fora (como um par de correquisitos, que só entra junto) não serve.
 */
export function paceFor(
    model: CurriculumModel,
    state: StateOf,
    semesters: number,
    { limit = 12, maxHours = null }: { limit?: number; maxHours?: number | null } = {}
): { maxSubjects: number; plan: GraduationPlan } | null {
    const blocked = alwaysBlocked(model, state);
    for (let maxSubjects = 1; maxSubjects <= limit; maxSubjects++) {
        const plan = planGraduation(model, state, { maxSubjects, maxHours, failures: [] });
        if (
            plan.remainingSemesters <= semesters &&
            plan.blocked.length <= blocked &&
            plan.optionalLeft === 0
        )
            return { maxSubjects, plan };
    }
    return null;
}

export interface FailureImpact {
    before: Forecast;
    after: Forecast;
    extraSemesters: number;
}

/** Reprovar nas matérias escolhidas: elas gastam o semestre e voltam ao plano. */
export function failureImpact(
    model: CurriculumModel,
    state: StateOf,
    codes: readonly string[],
    current: string,
    scenario: Scenario = SCENARIOS[1].scenario
): FailureImpact {
    const base = planGraduation(model, state, scenario);
    const failed = planGraduation(model, state, {
        ...scenario,
        failures: [...scenario.failures, ...codes]
    });
    return {
        before: forecast(base, current),
        after: forecast(failed, current),
        extraSemesters: failed.remainingSemesters - base.remainingSemesters
    };
}

export interface Unlock {
    subject: FlowSubject;
    /** matérias que passam a ter os pré-requisitos cumpridos ao ser aprovado nela */
    opens: FlowSubject[];
}

/** O que cada matéria em curso libera, supondo aprovação em todas as que estão em curso. */
export function unlockedByEnrolled(model: CurriculumModel, state: StateOf): Unlock[] {
    const passing: StateOf = Object.assign(
        (subject: FlowSubject) =>
            state(subject) === 'enrolled' ? ('completed' as const) : state(subject),
        { approved: state.taken, taken: state.taken }
    );
    const before = new Set(availableNow(model, state).map((subject) => subject.code));
    const opened = availableNow(model, passing).filter((subject) => !before.has(subject.code));
    return model.subjects
        .filter((subject) => state(subject) === 'enrolled')
        .map((subject) => ({
            subject,
            opens: opened.filter((item) => model.unlocks.get(subject.code)?.includes(item))
        }));
}

export interface Progress {
    percent: number;
    hoursDone: number;
    hoursTotal: number;
    inProgress: number;
}

/** Quanto do fluxo obrigatório já está concluído, em horas. */
export function progressOf(model: CurriculumModel, state: StateOf): Progress {
    const total = model.subjects.reduce((sum, subject) => sum + (subject.hours ?? 0), 0);
    const done = model.subjects
        .filter((subject) => state(subject) === 'completed')
        .reduce((sum, subject) => sum + (subject.hours ?? 0), 0);
    const inProgress = model.subjects
        .filter((subject) => state(subject) === 'enrolled')
        .reduce((sum, subject) => sum + (subject.hours ?? 0), 0);
    return {
        percent: total > 0 ? Math.floor((done * 100) / total) : 0,
        hoursDone: done,
        hoursTotal: total,
        inProgress
    };
}

/** Pré-requisitos que ainda faltam até chegar na matéria, na ordem de cursar (a opção alternativa mais curta). */
export function missingChain(model: CurriculumModel, state: StateOf, code: string): FlowSubject[] {
    const memo = new Map<string, FlowSubject[]>();
    const visiting = new Set<string>();
    const own = withinReach(model, state);
    const shortest = (groups: readonly (readonly string[])[]): FlowSubject[] => {
        let best: FlowSubject[] | undefined;
        for (const group of groups) {
            const unique = new Map<string, FlowSubject>();
            for (const item of group)
                for (const needed of visit(item)) unique.set(needed.code, needed);
            if (!best || unique.size < best.length) best = [...unique.values()];
        }
        return best ?? [];
    };
    const visit = (current: string): FlowSubject[] => {
        const subject = model.byCode.get(current);
        // requisito de fora do fluxo: o caminho é o de quem vale por ele
        if (!subject)
            return isDone(model, state, current)
                ? []
                : shortest((model.outside.get(current) ?? []).filter((group) => group.every(own)));
        if (state(subject) === 'completed') return [];
        const known = memo.get(current);
        if (known) return known;
        if (visiting.has(current)) return [];
        visiting.add(current);
        const groups = possibleGroups(model, state, subject.prerequisites);
        const before = shortest(groups.map((group) => group.map(({ code: item }) => item)));
        const result = [...before, subject];
        visiting.delete(current);
        memo.set(current, result);
        return result;
    };
    return visit(code);
}

/**
 * Pré-requisitos de fora do fluxo que ainda faltam para a matéria, quando nenhuma opção dispensa
 * eles (a opção com menos códigos assim).
 */
export function outsideRequirements(
    model: CurriculumModel,
    state: StateOf,
    { prerequisites }: Pick<SubjectStatus, 'prerequisites'>
): RequirementGroup['codes'] {
    const inFlow = (code: string) => model.byCode.has(code);
    const own = withinReach(model, state);
    const missing = prerequisites.map((group) =>
        group.codes.filter(
            (item) => !item.done && !requirementMet(model.outside, item.code, inFlow, own)
        )
    );
    return missing.toSorted((a, b) => a.length - b.length)[0] ?? [];
}

/** Em qual semestre do plano a matéria entra (1 = próximo semestre), ou `null` se não entra. */
export function termOf(plan: GraduationPlan, code: string): number | null {
    const term = plan.terms.find((item) => item.subjects.some((subject) => subject.code === code));
    return term?.index ?? null;
}

export interface Recovery {
    /** matérias por semestre para terminar no mesmo semestre de antes de reprovar; `null` se nem assim */
    maxSubjects: number | null;
    /** o plano normal, sem reprovar, como referência */
    base: Forecast;
}

/** Quantas matérias por semestre compensam as reprovações, sem atrasar a formatura. */
export function recoveryPace(
    model: CurriculumModel,
    state: StateOf,
    codes: readonly string[],
    current: string
): Recovery {
    const reference = planGraduation(model, state, SCENARIOS[1].scenario);
    const blocked = alwaysBlocked(model, state);
    for (let maxSubjects = SCENARIOS[1].scenario.maxSubjects; maxSubjects <= 12; maxSubjects++) {
        const plan = planGraduation(model, state, {
            maxSubjects,
            maxHours: null,
            failures: [...codes]
        });
        if (
            plan.remainingSemesters <= reference.remainingSemesters &&
            plan.blocked.length <= blocked &&
            plan.optionalLeft <= reference.optionalLeft
        )
            return { maxSubjects, base: forecast(reference, current) };
    }
    return { maxSubjects: null, base: forecast(reference, current) };
}

/** Média de horas aprovadas por semestre nos últimos semestres com aprovação; `null` sem histórico. */
export function ownPace(
    hoursBySemester: readonly { semester: string; hours: number }[],
    count = 4
): number | null {
    const recent = hoursBySemester.filter((item) => item.hours > 0).slice(-count);
    if (recent.length === 0) return null;
    return Math.round(recent.reduce((sum, item) => sum + item.hours, 0) / recent.length);
}

export interface FreeHoursRow {
    id: 'optional' | 'complementary';
    label: string;
    pending: number;
    perSemester: number;
    /** quantas matérias de 60h isso dá, por semestre */
    subjectsPerSemester: number;
}

/** Horas de optativas e complementares que faltam, divididas pelos semestres que sobram até a formatura. */
export function freeHoursPlan(
    workload: UserProfile['workload'],
    semesters: number
): FreeHoursRow[] {
    const count = Math.max(1, semesters);
    return requirements(workload)
        .filter((row) => row.id !== 'mandatory' && row.pending > 0)
        .map((row) => {
            const perSemester = Math.ceil(row.pending / count);
            return {
                id: row.id === 'optional' ? ('optional' as const) : ('complementary' as const),
                label: row.label,
                pending: row.pending,
                perSemester,
                subjectsPerSemester: Math.ceil(perSemester / 60)
            };
        });
}
