import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import type { UserProfile } from '#/queries/me';

import { getCurrentSemester } from '#/calendar';
import { coursePeriod, titleCase } from '#/lib/profile';
import { nowInBrasilia } from '#/lib/schedule';
import { badgeFor, badgesStore, wrappedBadgeSource } from '#/lib/wrapped/badges';
import { buildWrapped, type YearClassroom } from '#/lib/wrapped/build';
import { defaultWrappedPeriod, type WrappedPeriod } from '#/lib/wrapped/period';
import {
    allClassroomsQueryOptions,
    classroomFrequencyQueryOptions,
    classroomMembersQueryOptions,
    type Classroom
} from '#/queries/classrooms';

import type { PersonaKey, Wrapped, WrappedProgress } from './types';

/** Quantas turmas são lidas ao mesmo tempo: o suficiente para ser rápido sem pesar no SIGAA. */
export const WRAPPED_CONCURRENCY = 4;

// turmas que não chegaram a ser cursadas ficam fora da retrospectiva
const SKIPPED = new Set(['trancado', 'denied', 'pending_enrollment']);

export const countsInWrapped = (classroom: Classroom) =>
    !SKIPPED.has(classroom.status ?? '') && classroom.status !== undefined;

export type WrappedState =
    | { status: 'loading'; progress: WrappedProgress | null }
    | { status: 'error' }
    | { status: 'success'; wrapped: Wrapped };

/** Roda `task` sobre `items` com no máximo `limit` ao mesmo tempo, na ordem de chegada. */
export async function mapWithLimit<T, R>(
    items: readonly T[],
    limit: number,
    task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    const results: R[] = Array.from({ length: items.length });
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const index = next++;
            // oxlint-disable-next-line typescript/no-non-null-assertion -- índice dentro do tamanho
            results[index] = await task(items[index]!, index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

const progressByKey = new Map<string, WrappedProgress>();
const listeners = new Map<string, Set<() => void>>();

function setProgress(key: string, progress: WrappedProgress | null) {
    if (progress) progressByKey.set(key, progress);
    else progressByKey.delete(key);
    for (const listener of listeners.get(key) ?? []) listener();
}

function useProgress(key: string): WrappedProgress | null {
    const subscribe = useCallback(
        (listener: () => void) => {
            const set = listeners.get(key) ?? new Set();
            set.add(listener);
            listeners.set(key, set);
            return () => set.delete(listener);
        },
        [key]
    );
    return useSyncExternalStore(
        subscribe,
        () => progressByKey.get(key) ?? null,
        () => null
    );
}

async function loadClassroom(
    queryClient: QueryClient,
    classroom: Classroom
): Promise<YearClassroom> {
    // Falha numa turma não derruba a retrospectiva: ela só fica sem aulas ou colegas.
    const [frequency, members] = await Promise.all([
        queryClient.fetchQuery(classroomFrequencyQueryOptions(classroom.id)).catch(() => null),
        queryClient.fetchQuery(classroomMembersQueryOptions(classroom.id)).catch(() => null)
    ]);
    return {
        id: classroom.id,
        semester: classroom.semester,
        code: classroom.subject.code,
        name: titleCase(classroom.subject.name),
        hours: classroom.subject.hours ?? null,
        professors: classroom.professors.map((professor) => ({
            key: String(professor.siape ?? professor.name),
            name: titleCase(professor.name),
            photo: professor.photo
        })),
        grade: classroom.grade ?? null,
        schedule: classroom.schedule ?? null,
        lessons: frequency?.lessons ?? [],
        students: (members?.students ?? []).map((student) => ({
            key: student.registration,
            name: titleCase(student.name),
            photo: student.photo ?? null
        }))
    };
}

export async function loadWrapped(
    queryClient: QueryClient,
    user: UserProfile,
    period: WrappedPeriod,
    onProgress: (progress: WrappedProgress) => void
): Promise<Wrapped> {
    const all = await queryClient.fetchQuery(allClassroomsQueryOptions);
    const own = all.filter(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    let synced = 0;
    onProgress({ synced, total: own.length, grades_synced: true });
    const classrooms = await mapWithLimit(own, WRAPPED_CONCURRENCY, async (classroom) => {
        const loaded = await loadClassroom(queryClient, classroom);
        onProgress({ synced: ++synced, total: own.length, grades_synced: true });
        return loaded;
    });
    const wrapped = buildWrapped({
        period,
        today: nowInBrasilia().date,
        registration: user.registration,
        classrooms,
        entrySemester: user.entry_semester ?? null,
        integralization: user.integralization ?? null,
        profile: {
            firstName: titleCase(user.name.split(/\s+/)[0] ?? user.name),
            photo: user.photo ?? null,
            course: user.course ? titleCase(user.course.name) : null,
            period: coursePeriod(user.entry_semester ?? null, getCurrentSemester()?.semester)
        }
    });
    return withBadges(wrapped, user.registration);
}

/** Marca o que já foi resgatado e oferece só os emblemas ainda não conquistados. */
export function withBadges(wrapped: Wrapped, registration: string): Wrapped {
    const claimed = badgesStore(registration).getSnapshot();
    const owned = new Set(Object.values(claimed).map((badge) => badge.key));
    const current = claimed[wrappedBadgeSource(wrapped.periodKey)];
    return {
        ...wrapped,
        badges: wrapped.unlockedPersonas
            .map((persona) => persona.key as PersonaKey)
            .filter((key) => !owned.has(key))
            .map(badgeFor),
        badgeClaimed: current !== undefined,
        claimedBadge: current
    };
}

export const wrappedQueryKey = (registration: string, periodKey: string) =>
    ['wrapped', registration, periodKey] as const;

/**
 * A retrospectiva do período, calculada aqui no navegador. Reaproveita o cache das telas de
 * frequência e de colegas, por isso a segunda abertura é imediata. Nada sai do aparelho.
 */
export function useWrapped(user: UserProfile, period?: WrappedPeriod): WrappedState {
    const queryClient = useQueryClient();
    const chosen = useMemo(() => period ?? defaultWrappedPeriod(), [period]);
    const key = `${user.registration}:${chosen.key}`;
    const progress = useProgress(key);
    const query = useQuery({
        queryKey: wrappedQueryKey(user.registration, chosen.key),
        queryFn: async () => {
            try {
                return await loadWrapped(queryClient, user, chosen, (next) =>
                    setProgress(key, next)
                );
            } finally {
                setProgress(key, null);
            }
        },
        staleTime: Infinity,
        retry: false
    });
    if (query.data) {
        const fresh = withBadges(query.data, user.registration);
        return { status: 'success', wrapped: fresh };
    }
    if (query.isError) return { status: 'error' };
    return { status: 'loading', progress };
}

/** Prepara a retrospectiva em segundo plano, para o cartão abrir sem espera. */
export function useWrappedSummary(user: UserProfile | null | undefined, period?: WrappedPeriod) {
    const queryClient = useQueryClient();
    const chosen = useMemo(() => period ?? defaultWrappedPeriod(), [period]);
    useQuery({
        queryKey: wrappedQueryKey(user?.registration ?? '', chosen.key),
        queryFn: () => loadWrapped(queryClient, user as UserProfile, chosen, () => {}),
        enabled: !!user,
        staleTime: Infinity,
        retry: false
    });
}
