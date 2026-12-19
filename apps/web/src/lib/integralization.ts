/**
 * Cálculo único da integralização, usado no perfil e no simulador. Parte sempre das cargas
 * horárias do SIGAA (total e pendências); o percentual que o SIGAA exibe vem arredondado para
 * inteiro e não serve de base para outra conta. Arredonda-se só na hora de mostrar.
 */
import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import { approvedCodes } from '#/queries/subjects';

type Workload = Pick<
    NonNullable<UserProfile['workload']>,
    'total' | 'pending_mandatory' | 'pending_optional' | 'pending_complementary'
>;

export interface Hours {
    mandatory: number;
    optional: number;
    complementary: number;
    /** módulo livre: conta como optativa, até o teto de eletivas da matriz */
    free: number;
}

export function curriculumProgress(workload: Workload | null | undefined) {
    if (!workload) return null;
    const { total, pending_mandatory, pending_optional, pending_complementary } = workload;
    const values = [total, pending_mandatory, pending_optional, pending_complementary];
    const pending = pending_mandatory + pending_optional + pending_complementary;
    if (values.some((hours) => !Number.isFinite(hours) || hours < 0) || pending > total)
        return null;
    return { total, pending, completed: total - pending };
}

/** Quanto ainda cabe de módulo livre; `null` quando a matriz não informa o teto. */
export function freeRoom(classrooms: readonly Classroom[], limit: number | null | undefined) {
    if (limit == null || !Number.isFinite(limit) || limit < 0) return null;
    const approved = approvedCodes([...classrooms]);
    const done = new Map<string, number>();
    for (const { subject } of classrooms) {
        if (subject.kind === 'free' && approved.has(subject.code) && subject.hours)
            done.set(subject.code, subject.hours);
    }
    const used = [...done.values()].reduce((sum, hours) => sum + hours, 0);
    return Math.max(0, limit - used);
}

/** O que dessas horas abate pendência: cada categoria só até o que falta nela. */
export function creditedHours(workload: Workload, hours: Hours, room: number | null) {
    const free = Math.min(hours.free, room ?? 0);
    return {
        mandatory: Math.min(hours.mandatory, workload.pending_mandatory),
        optional: Math.min(hours.optional + free, workload.pending_optional),
        complementary: Math.min(hours.complementary, workload.pending_complementary)
    };
}

export const integralizationPercent = (progress: { total: number; completed: number }, added = 0) =>
    Math.min(100, ((progress.completed + added) / progress.total) * 100);

/**
 * Duas casas para mostrar, sem nunca subir para o inteiro seguinte: 69,996% não pode aparecer como
 * 70% a quem precisa de 70% para cursar uma disciplina.
 */
export function shownPercent(value: number) {
    const rounded = Math.round(value * 100) / 100;
    return Math.floor(rounded) > Math.floor(value) ? Math.floor(value * 100) / 100 : rounded;
}
