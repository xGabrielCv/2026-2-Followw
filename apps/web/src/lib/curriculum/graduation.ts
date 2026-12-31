import type { CurriculumModel, FlowSubject, StateOf } from '#/lib/curriculum/types';
import type { CourseCurriculum } from '#/queries/curriculum';

import { normalizeCurriculum } from '#/lib/curriculum/model';
import { effectiveEquivalences } from '#/queries/subjects';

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
 * Projeção dos semestres que faltam, só com o fluxo obrigatório do curso e o histórico do aluno.
 * É uma estimativa por regras: respeita pré-requisitos (qualquer grupo alternativo inteiro
 * cumprido) e correquisitos (no mesmo semestre ou antes), a carga escolhida e as reprovações que o
 * aluno quiser simular. NÃO confirma integralização, optativas, complementares, vagas, oferta por
 * semestre; requisitos externos só valem quando confirmados no histórico ou manualmente.
 */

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
    hours: number;
}

export interface GraduationPlan {
    terms: Term[];
    remainingSemesters: number;
    remainingSubjects: number;
    remainingHours: number;
    /** matérias que mais atrasam: maior cadeia de dependentes por trás delas */
    bottlenecks: { code: string; name: string; chain: number; unlocks: number }[];
    /** não entraram no plano e por quê (ciclo, dado faltando) */
    blocked: { code: string; name: string; reason: string }[];
}

export const MAX_TERMS = 20;

type Groups = FlowSubject['prerequisites'];

/** Um grupo alternativo completo precisa estar confirmado. */
function groupsMet(groups: Groups, done: ReadonlySet<string>): boolean {
    if (!groups?.length) return true;
    return groups.some((group) => group.length > 0 && group.every(({ code }) => done.has(code)));
}

function companions(
    rootCode: string,
    candidates: ReadonlyMap<string, FlowSubject>,
    done: ReadonlySet<string>,
    chosen: ReadonlySet<string>,
    fits: (items: FlowSubject[]) => boolean
): FlowSubject[] | null {
    let budget = 1000;
    function expand(
        code: string,
        bundle: Map<string, FlowSubject>
    ): Map<string, FlowSubject> | null {
        if (done.has(code) || chosen.has(code) || bundle.has(code)) return bundle;
        if (--budget < 0) return null;
        const subject = candidates.get(code);
        if (!subject) return null;
        const next = new Map(bundle).set(code, subject);
        if (!fits([...next.values()])) return null;
        if (!subject.corequisites?.length) return next;
        for (const group of subject.corequisites) {
            if (!group.length) continue;
            let branch: Map<string, FlowSubject> | null = next;
            for (const requirement of group) {
                branch = expand(requirement.code, branch);
                if (!branch) break;
            }
            if (branch) return branch;
        }
        return null;
    }
    const result = expand(rootCode, new Map());
    return result ? [...result.values()] : null;
}

function covers(subject: FlowSubject, done: ReadonlySet<string>) {
    return (
        done.has(subject.code) ||
        (subject.equivalences?.some(
            (group) => group.length > 0 && group.every(({ code }) => done.has(code))
        ) ??
            false)
    );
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

export function planGraduation(
    model: CurriculumModel,
    state: StateOf,
    scenario: Scenario
): GraduationPlan {
    const chain = dependencyChains(model);
    // o histórico fora do fluxo (optativas, códigos novos) também cumpre pré-requisitos
    const done = new Set<string>([...(state.approved ?? []), ...(scenario.completedCodes ?? [])]);
    const enrolled: FlowSubject[] = [];
    for (const subject of model.subjects) {
        const current = state(subject);
        if (current === 'completed') done.add(subject.code);
        else if (current === 'enrolled') enrolled.push(subject);
    }
    // reprovar na matéria em curso derruba também a turma equivalente que a cobriria
    const failedNow = enrolled.filter((subject) => scenario.failures.includes(subject.code));
    const lost = new Set(scenario.failures);
    for (const subject of failedNow)
        for (const group of effectiveEquivalences(subject))
            if (group.length > 0 && group.every(({ code }) => state.taken?.has(code)))
                for (const { code } of group) lost.add(code);
    if (scenario.enrolledPass !== false)
        for (const code of [...(state.taken ?? []), ...enrolled.map((subject) => subject.code)])
            if (!lost.has(code)) done.add(code);
    const completeEquivalences = () => {
        let changed = true;
        while (changed) {
            changed = false;
            for (const subject of model.subjects) {
                if (!done.has(subject.code) && covers(subject, done)) {
                    done.add(subject.code);
                    changed = true;
                }
            }
        }
    };
    completeEquivalences();
    const open = model.subjects.filter((subject) => !done.has(subject.code));
    const remainingHours = open.reduce((total, subject) => total + (subject.hours ?? 0), 0);

    const pending = new Map(open.map((subject) => [subject.code, subject]));
    // quem reprova no semestre em andamento já gastou essa tentativa: no próximo, só repete
    const failedOnce = new Set(failedNow.map((subject) => subject.code));
    const terms: Term[] = [];
    const priority = (a: FlowSubject, b: FlowSubject) =>
        (chain.get(b.code) ?? 0) - (chain.get(a.code) ?? 0) ||
        (model.unlocks.get(b.code)?.length ?? 0) - (model.unlocks.get(a.code)?.length ?? 0) ||
        a.period - b.period ||
        a.code.localeCompare(b.code);

    while (pending.size > 0 && terms.length < MAX_TERMS) {
        const candidates = [...pending.values()]
            .filter((subject) => groupsMet(subject.prerequisites, done))
            .toSorted(priority);
        const chosen: FlowSubject[] = [];
        let hours = 0;
        const available = new Map(candidates.map((subject) => [subject.code, subject]));
        const fits = (items: FlowSubject[]) =>
            chosen.length + items.length <= scenario.maxSubjects &&
            (scenario.maxHours == null ||
                hours + items.reduce((total, subject) => total + (subject.hours ?? 0), 0) <=
                    scenario.maxHours);
        const take = (subject: FlowSubject) => {
            chosen.push(subject);
            hours += subject.hours ?? 0;
        };
        for (const subject of candidates) {
            if (chosen.includes(subject)) continue;
            const bundle = companions(
                subject.code,
                available,
                done,
                new Set(chosen.map((item) => item.code)),
                fits
            );
            if (bundle) for (const item of bundle) take(item);
        }
        if (chosen.length === 0) break;
        const failed = chosen.filter(
            (subject) => scenario.failures.includes(subject.code) && !failedOnce.has(subject.code)
        );
        for (const subject of failed) failedOnce.add(subject.code);
        const passed = chosen.filter((subject) => !failed.includes(subject));
        for (const subject of passed) done.add(subject.code);
        completeEquivalences();
        for (const code of pending.keys()) if (done.has(code)) pending.delete(code);
        terms.push({ index: terms.length + 1, subjects: passed, failed, hours });
    }

    const blocked = [...pending.values()].map((subject) => ({
        code: subject.code,
        name: subject.name,
        reason: groupsMet(subject.prerequisites, done)
            ? 'não coube nos semestres simulados'
            : 'pré-requisito não confirmado no histórico nem neste plano'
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
