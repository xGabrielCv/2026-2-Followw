import type { Classroom } from '#/queries/classrooms';
import type { UserProfile } from '#/queries/me';

import {
    creditedHours,
    curriculumProgress,
    freeRoom,
    integralizationPercent
} from '#/lib/integralization';
import { approvedCodes } from '#/queries/subjects';

export type Outcome = 'pending' | 'approved' | 'failed' | 'withdrawn';
export type Category = 'mandatory' | 'optional' | 'complementary' | 'free' | 'unknown';
export type Scenario = Record<string, { outcome: Outcome; category: Category }>;

export interface ExtraHoursSimulation {
    optional?: number;
    complementary?: number;
}

function extraHours(hours = 0) {
    return Number.isFinite(hours) ? Math.max(0, Math.floor(hours)) : 0;
}

export function integralizationSubjects(classrooms: Classroom[], semester: string) {
    const approved = approvedCodes(classrooms);
    const unique = new Map<string, Classroom>();
    for (const item of classrooms) {
        if (
            item.semester !== semester ||
            !item.current ||
            item.grade != null ||
            approved.has(item.subject.code) ||
            (item.status && item.status !== 'cursando')
        )
            continue;
        if (!unique.has(item.subject.code)) unique.set(item.subject.code, item);
    }
    return [...unique.values()];
}

export function simulateIntegralization(
    user: Pick<UserProfile, 'workload' | 'integralization'> & {
        elective_max_workload?: number | null;
    },
    items: Classroom[],
    scenario: Scenario,
    history: Classroom[] = [],
    extra: ExtraHoursSimulation = {},
    /** módulo livre que ainda cabe numa matriz alternativa; sem ele, conta pela matriz do SIGAA */
    freeLeft?: number | null
) {
    const progress = curriculumProgress(user.workload);
    if (!progress?.total || !user.workload) return null;
    const official = user.integralization;
    const room = freeLeft === undefined ? freeRoom(history, user.elective_max_workload) : freeLeft;
    const approved = {
        mandatory: 0,
        optional: extraHours(extra.optional),
        complementary: extraHours(extra.complementary),
        free: 0
    };
    const uncertain: string[] = [];
    const seen = new Set<string>();
    for (const item of items) {
        const code = item.subject.code;
        if (seen.has(code)) continue;
        seen.add(code);
        const choice = scenario[code];
        if (choice?.outcome !== 'approved') continue;
        const category = choice.category;
        const hours = item.subject.hours;
        if (
            category === 'unknown' ||
            (category === 'free' && room === null) ||
            hours == null ||
            !Number.isFinite(hours) ||
            hours <= 0
        ) {
            uncertain.push(item.subject.name);
            continue;
        }
        approved[category] += hours;
    }
    const credited = creditedHours(user.workload, approved, room);
    const added = credited.mandatory + credited.optional + credited.complementary;
    const future = integralizationPercent(progress, added);
    const pendingBefore = {
        mandatory: user.workload.pending_mandatory,
        optional: user.workload.pending_optional,
        complementary: user.workload.pending_complementary,
        total: progress.pending
    };
    const pendingAfter = {
        mandatory: Math.max(0, pendingBefore.mandatory - credited.mandatory),
        optional: Math.max(0, pendingBefore.optional - credited.optional),
        complementary: Math.max(0, pendingBefore.complementary - credited.complementary),
        total: Math.max(0, progress.pending - added)
    };
    return {
        // exato pelas horas; `official` é o inteiro que o SIGAA exibe
        current: integralizationPercent(progress),
        official:
            official != null && Number.isFinite(official) && official >= 0 && official <= 100
                ? official
                : null,
        future,
        officialFuture: Math.min(100, Math.round(future)),
        added,
        credited,
        uncertain,
        completedBefore: progress.completed,
        completedAfter: Math.min(progress.total, progress.completed + added),
        pendingBefore,
        pendingAfter,
        total: progress.total
    };
}
