import type { CurriculumModel, FlowSubject, StateOf } from '#/lib/curriculum/types';
import type { CourseCurriculum } from '#/queries/curriculum';

import { normalizeCurriculum } from '#/lib/curriculum/model';
import { requirementMet } from '#/lib/curriculum/relations';
import { covered, effectiveEquivalences } from '#/queries/subjects';

export function planningModel(
    curriculum: CourseCurriculum,
    extras: readonly string[]
): CurriculumModel {
    const selected = new Set(extras);
    const additional = [
        ...curriculum.periods
            .filter((block) => block.period === 0)
            .flatMap((block) => block.subjects),
        ...curriculum.complementary
    ];
    return normalizeCurriculum({
        ...curriculum,
        periods: [
            ...curriculum.periods.filter((block) => block.period > 0),
            { period: 1, subjects: additional.filter((subject) => selected.has(subject.code)) }
        ]
    });
}

/**
 * Projeção dos semestres que faltam, com o fluxo obrigatório do curso e o histórico do aluno.
 * É uma estimativa por regras: respeita pré-requisitos (qualquer grupo alternativo inteiro
 * cumprido) e correquisitos (no mesmo semestre ou antes), a carga escolhida e as reprovações que o
 * aluno quiser simular. As horas de optativas que faltam entram no espaço que sobra em cada
 * semestre: sem elas, a data sairia anos antes da real em muitos cursos. NÃO confirma
 * integralização, complementares, vagas, oferta por semestre; requisitos externos só valem quando
 * confirmados no histórico ou manualmente.
 */

/** O aluno ainda não escolheu as optativas: cada uma conta como a matéria mais comum da UnB. */
export const ELECTIVE_HOURS = 60;

export interface Scenario {
    /** quantidade máxima de matérias por semestre */
    maxSubjects: number;
    /** limite de horas por semestre; `null` = só pela quantidade */
    maxHours: number | null;
    /** matérias em que o aluno reprova na primeira tentativa (gasta o semestre e repete) */
    failures: string[];
    /** as matérias "em curso" terminam aprovadas? (padrão: sim) */
    enrolledPass?: boolean;
    completedCodes?: readonly string[];
    /** quantas matérias de gargalo listar (padrão 5) */
    bottleneckLimit?: number;
}

export interface Term {
    /** 1 = próximo semestre */
    index: number;
    subjects: FlowSubject[];
    /** matérias reprovadas neste semestre (simulação) */
    failed: FlowSubject[];
    /** só das matérias acima; as optativas têm a conta delas */
    hours: number;
    /** optativas à escolha do aluno que cabem neste semestre */
    optional: { subjects: number; hours: number };
}

export interface GraduationPlan {
    terms: Term[];
    remainingSemesters: number;
    /** obrigatórias que faltam */
    remainingSubjects: number;
    remainingHours: number;
    /** horas de optativas que faltam, e as que não couberam nos semestres simulados */
    optionalHours: number;
    optionalLeft: number;
    /** matérias que mais atrasam: maior cadeia de dependentes por trás delas */
    bottlenecks: { code: string; name: string; chain: number; unlocks: number }[];
    /** não entraram no plano e por quê (ciclo, dado faltando) */
    blocked: { code: string; name: string; reason: string }[];
}

export const MAX_TERMS = 20;

type Groups = FlowSubject['prerequisites'];

/** Um grupo alternativo completo precisa estar confirmado. */
function groupsMet(groups: Groups, met: (code: string) => boolean): boolean {
    if (!groups?.length) return true;
    return groups.some((group) => group.length > 0 && group.every(({ code }) => met(code)));
}

function companions(
    rootCode: string,
    outside: CurriculumModel['outside'],
    candidates: ReadonlyMap<string, FlowSubject>,
    met: (code: string, also: (code: string) => boolean) => boolean,
    fits: (items: FlowSubject[]) => boolean
): FlowSubject[] | null {
    type Bundle = Map<string, FlowSubject>;
    let budget = 1000;
    function expandAll(codes: readonly string[], bundle: Bundle): Bundle | null {
        let branch: Bundle | null = bundle;
        for (const code of codes) {
            branch = expand(code, branch);
            if (!branch) return null;
        }
        return branch;
    }
    function firstOf(groups: readonly (readonly string[])[], bundle: Bundle): Bundle | null {
        for (const group of groups) {
            const branch = group.length > 0 ? expandAll(group, bundle) : null;
            if (branch) return branch;
        }
        return null;
    }
    function expand(code: string, bundle: Bundle): Bundle | null {
        if (met(code, (other) => bundle.has(other))) return bundle;
        if (--budget < 0) return null;
        const subject = candidates.get(code);
        // requisito de fora do fluxo: entra quem vale por ele
        if (!subject) return firstOf(outside.get(code) ?? [], bundle);
        const next = new Map(bundle).set(code, subject);
        if (!fits([...next.values()])) return null;
        if (!subject.corequisites?.length) return next;
        return firstOf(
            subject.corequisites.map((group) => group.map((requirement) => requirement.code)),
            next
        );
    }
    const result = expand(rootCode, new Map());
    return result ? [...result.values()] : null;
}

/** O que foi cursado até aqui e o que isso cumpre: um só nível, sem equivalente de equivalente. */
interface Progress {
    taken: Set<string>;
    done: Set<string>;
}

function completeEquivalences(subjects: FlowSubject[], { taken, done }: Progress) {
    for (const subject of subjects) if (covered(taken, subject)) done.add(subject.code);
}

/** Para cada matéria, o tamanho da maior cadeia de dependentes (diretos e indiretos) depois dela. */
export function dependencyChains(model: CurriculumModel): Map<string, number> {
    const chain = new Map<string, number>();
    const visiting = new Set<string>();
    const visit = (code: string): number => {
        const known = chain.get(code);
        if (known !== undefined) return known;
        if (visiting.has(code)) return 0; // ciclo no dado: não trava
        visiting.add(code);
        const dependents = (model.unlocks.get(code) ?? []).filter((next) => next.code !== code);
        const value = dependents.length ? 1 + Math.max(...dependents.map((s) => visit(s.code))) : 0;
        visiting.delete(code);
        chain.set(code, value);
        return value;
    };
    for (const subject of model.subjects) visit(subject.code);
    return chain;
}

/** Optativas que cabem nas vagas e nas horas que sobram de um semestre. */
function electivesThatFit(
    left: number,
    used: { subjects: number; hours: number },
    limit: Scenario
) {
    const electives = { subjects: 0, hours: 0 };
    const cap = limit.maxHours ?? Infinity;
    while (left > electives.hours && used.subjects + electives.subjects < limit.maxSubjects) {
        // com um teto menor que uma matéria comum, a optativa é do tamanho do teto
        const next = Math.min(ELECTIVE_HOURS, left - electives.hours, cap);
        if (used.hours + electives.hours + next > cap) break;
        electives.subjects += 1;
        electives.hours += next;
    }
    return electives;
}

type Order = (a: FlowSubject, b: FlowSubject) => number;
const byHours: Order = (a, b) => (b.hours ?? 0) - (a.hours ?? 0);
const byFlow: Order = (a, b) => a.period - b.period || a.code.localeCompare(b.code);

export function planGraduation(
    model: CurriculumModel,
    state: StateOf,
    scenario: Scenario
): GraduationPlan {
    const chain = dependencyChains(model);
    // o histórico fora do fluxo (optativas, códigos novos) também cumpre pré-requisitos
    const taken = new Set<string>([...(state.approved ?? []), ...(scenario.completedCodes ?? [])]);
    const done = new Set(taken);
    const enrolled: FlowSubject[] = [];
    for (const subject of model.subjects) {
        const current = state(subject);
        if (current === 'completed') {
            done.add(subject.code);
            if (!state.approved) taken.add(subject.code);
        } else if (current === 'enrolled') enrolled.push(subject);
    }
    // reprovar na matéria em curso derruba também a turma equivalente que a cobriria
    const failedNow = enrolled.filter((subject) => scenario.failures.includes(subject.code));
    const lost = new Set(scenario.failures);
    for (const subject of failedNow)
        for (const group of effectiveEquivalences(subject))
            if (group.length > 0 && group.every(({ code }) => state.taken?.has(code)))
                for (const { code } of group) lost.add(code);
    if (scenario.enrolledPass !== false) {
        const current = enrolled.map((subject) => subject.code);
        for (const code of state.taken ?? current) if (!lost.has(code)) taken.add(code);
        for (const code of [...taken, ...current]) if (!lost.has(code)) done.add(code);
    }
    completeEquivalences(model.subjects, { taken, done });
    const open = model.subjects.filter((subject) => !done.has(subject.code));
    const remainingHours = open.reduce((total, subject) => total + (subject.hours ?? 0), 0);
    const optionalHours = Math.max(0, state.optional ?? 0);

    const byChain: Order = (a, b) => (chain.get(b.code) ?? 0) - (chain.get(a.code) ?? 0);
    const byUnlocks: Order = (a, b) =>
        (model.unlocks.get(b.code)?.length ?? 0) - (model.unlocks.get(a.code)?.length ?? 0);

    /** Um plano inteiro, escolhendo a cada semestre pela ordem dada. */
    const schedule = (order: Order) => {
        const sofar: Progress = { taken: new Set(taken), done: new Set(done) };
        const met = (code: string) =>
            requirementMet(
                model.outside,
                code,
                (item) => sofar.done.has(item),
                (item) => sofar.taken.has(item)
            );
        const pending = new Map(open.map((subject) => [subject.code, subject]));
        // quem reprova no semestre em andamento já gastou essa tentativa: no próximo, só repete
        const failedOnce = new Set(failedNow.map((subject) => subject.code));
        const terms: Term[] = [];
        let electives = optionalHours;
        while ((pending.size > 0 || electives > 0) && terms.length < MAX_TERMS) {
            const candidates = [...pending.values()]
                .filter((subject) => groupsMet(subject.prerequisites, met))
                .toSorted((a, b) => order(a, b) || byFlow(a, b));
            const chosen = new Map<string, FlowSubject>();
            let hours = 0;
            const available = new Map(candidates.map((subject) => [subject.code, subject]));
            const fits = (items: FlowSubject[]) =>
                chosen.size + items.length <= scenario.maxSubjects &&
                (scenario.maxHours == null ||
                    hours + items.reduce((total, subject) => total + (subject.hours ?? 0), 0) <=
                        scenario.maxHours);
            for (const subject of candidates) {
                if (chosen.has(subject.code)) continue;
                const bundle = companions(
                    subject.code,
                    model.outside,
                    available,
                    (code, also) => {
                        const now = (item: string) => chosen.has(item) || also(item);
                        return requirementMet(
                            model.outside,
                            code,
                            (item) => sofar.done.has(item) || now(item),
                            (item) => sofar.taken.has(item) || now(item)
                        );
                    },
                    fits
                );
                for (const item of bundle ?? []) {
                    chosen.set(item.code, item);
                    hours += item.hours ?? 0;
                }
            }
            // as obrigatórias escolhem primeiro; as optativas ficam com o que sobra
            const optional = electivesThatFit(
                electives,
                { subjects: chosen.size, hours },
                scenario
            );
            electives -= optional.hours;
            if (chosen.size === 0 && optional.subjects === 0) break;
            const attempted = [...chosen.values()];
            const failed = attempted.filter(
                ({ code }) => scenario.failures.includes(code) && !failedOnce.has(code)
            );
            for (const { code } of failed) failedOnce.add(code);
            const passed = attempted.filter((subject) => !failed.includes(subject));
            for (const { code } of passed) {
                sofar.taken.add(code);
                sofar.done.add(code);
            }
            completeEquivalences([...pending.values()], sofar);
            for (const code of pending.keys()) if (sofar.done.has(code)) pending.delete(code);
            terms.push({ index: terms.length + 1, subjects: passed, failed, hours, optional });
        }
        return { terms, pending, electives, met, ...sofar };
    };

    // primeiro o que destrava a cadeia mais longa. Com teto de horas apertado, começar pelas
    // matérias maiores às vezes fecha um semestre antes: fica o plano que deixa menos de fora e,
    // no empate, o mais curto
    const plans = [
        schedule((a, b) => byChain(a, b) || byUnlocks(a, b)),
        schedule((a, b) => byHours(a, b) || byChain(a, b))
    ];
    const [best] = plans.toSorted(
        (a, b) =>
            a.pending.size - b.pending.size ||
            a.electives - b.electives ||
            a.terms.length - b.terms.length
    );
    const { terms, pending, met } = best;

    // quem depende de algo que nunca entra também não entra: aí não é falta de espaço
    const stuck = new Set<string>();
    const coming = (code: string) => pending.has(code) && !stuck.has(code);
    const possible = (code: string) =>
        requirementMet(
            model.outside,
            code,
            (item) => best.done.has(item) || coming(item),
            (item) => best.taken.has(item) || coming(item)
        );
    for (let before = -1; before < stuck.size;) {
        before = stuck.size;
        for (const subject of pending.values())
            if (
                !groupsMet(subject.prerequisites, possible) ||
                !groupsMet(subject.corequisites, possible)
            )
                stuck.add(subject.code);
    }
    const blocked = [...pending.values()].map((subject) => ({
        code: subject.code,
        name: subject.name,
        reason: !groupsMet(subject.prerequisites, met)
            ? 'pré-requisito não confirmado no histórico nem neste plano'
            : !groupsMet(subject.corequisites, possible)
              ? 'correquisito não confirmado no histórico nem neste plano'
              : 'não coube nos semestres simulados'
    }));
    const bottlenecks = open
        .map((subject) => ({
            code: subject.code,
            name: subject.name,
            chain: chain.get(subject.code) ?? 0,
            unlocks: model.unlocks.get(subject.code)?.length ?? 0
        }))
        .filter((entry) => entry.chain > 0)
        .toSorted(
            (a, b) => b.chain - a.chain || b.unlocks - a.unlocks || a.code.localeCompare(b.code)
        )
        .slice(0, scenario.bottleneckLimit ?? 5);

    return {
        terms,
        remainingSemesters: terms.length,
        remainingSubjects: open.length,
        remainingHours,
        optionalHours,
        optionalLeft: best.electives,
        bottlenecks,
        blocked
    };
}

export const SCENARIOS: { id: string; label: string; scenario: Scenario }[] = [
    {
        id: 'light',
        label: 'Leve (4 matérias)',
        scenario: { maxSubjects: 4, maxHours: null, failures: [] }
    },
    {
        id: 'normal',
        label: 'Normal (5 matérias)',
        scenario: { maxSubjects: 5, maxHours: null, failures: [] }
    },
    {
        id: 'heavy',
        label: 'Pesada (7 matérias)',
        scenario: { maxSubjects: 7, maxHours: null, failures: [] }
    }
];
