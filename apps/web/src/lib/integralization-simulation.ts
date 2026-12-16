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

export function integralizationSubjects(classrooms: Classroom[], semester: string) {
    const approved = approvedCodes(classrooms);
    const unique = new Map<string, Classroom>();
    for (const item of classrooms) {
        if (
            item.semester !== semester ||
            !item.current ||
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
    history: Classroom[] = []
) {
    const progress = curriculumProgress(user.workload);
    if (!progress?.total || !user.workload) return null;
    const official = user.integralization;
    const room = freeRoom(history, user.elective_max_workload);
    const approved = { mandatory: 0, optional: 0, complementary: 0, free: 0 };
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
    return {
        // exato pelas horas; `official` é o inteiro que o SIGAA exibe
        current: integralizationPercent(progress),
        official:
            official != null && Number.isFinite(official) && official >= 0 && official <= 100
                ? official
                : null,
        future: integralizationPercent(progress, added),
        added,
        credited,
        uncertain,
        total: progress.total
    };
}
