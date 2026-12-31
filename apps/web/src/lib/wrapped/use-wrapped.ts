import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import type { UserProfile } from '#/queries/me';

import { getCurrentSemester, getSemester } from '#/calendar';
import { curriculumProgress } from '#/lib/integralization';
import { coursePeriod, titleCase } from '#/lib/profile';
import { nowInBrasilia } from '#/lib/schedule';
import { buildAudit } from '#/lib/wrapped/audit';
import { badgeFor, badgesStore, wrappedBadgeSource } from '#/lib/wrapped/badges';
import { buildWrapped, type YearClassroom } from '#/lib/wrapped/build';
import {
    buildComparisons,
    cohortApprovalRate,
    type PublicCourseMetrics
} from '#/lib/wrapped/compare';
import { defaultWrappedPeriod, type WrappedPeriod } from '#/lib/wrapped/period';
import { plannedSlotLessons } from '#/lib/wrapped/planned';
import { estimateCourseProgress } from '#/lib/wrapped/progress';
import { useAppConfig } from '#/queries/app-config';
import {
    allClassroomsQueryOptions,
    classroomFrequencyQueryOptions,
    classroomMembersQueryOptions,
    classroomsFrequenciesQueryOptions,
    classroomsMembersQueryOptions,
    classroomsStatisticsQueryOptions,
    classroomStatisticsQueryOptions,
    statisticsStaleTime,
    type Classroom
} from '#/queries/classrooms';
import { coursesIndicatorsSummaryQueryOptions } from '#/queries/indicators';
import { settingsStore, syncStatisticsSharing } from '#/queries/settings';

import type { Wrapped, WrappedProgress } from './types';

/** Quantas turmas são lidas ao mesmo tempo: o suficiente para ser rápido sem pesar no SIGAA. */
export const WRAPPED_CONCURRENCY = 6;
/** Em segundo plano, usa menos concorrência e cede o navegador entre turmas para não travar a tela. */
export const WRAPPED_BACKGROUND_CONCURRENCY = 2;
export const WRAPPED_BACKGROUND_YIELD_MS = 80;

// turmas que não chegaram a ser cursadas ficam fora da retrospectiva
const SKIPPED = new Set(['trancado', 'denied', 'pending_enrollment']);

/** A menção que o SIGAA já traz, mesmo com a turma ainda listada como atual depois das aulas. */
export const reportedGrade = (classroom: Classroom) =>
    classroom.grade ?? classroom.reported_grade ?? null;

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
    task: (item: T, index: number) => Promise<R>,
    yieldMs = 0
): Promise<R[]> {
    const results: R[] = Array.from({ length: items.length });
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const index = next++;
            // oxlint-disable-next-line eslint/no-await-in-loop -- este laço limita a concorrência
            results[index] = await task(items[index], index);
            if (yieldMs > 0 && next < items.length) {
                // oxlint-disable-next-line eslint/no-await-in-loop -- cede a thread entre lotes em segundo plano
                await new Promise<void>((resolve) => setTimeout(resolve, yieldMs));
            }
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
            return () => {
                set.delete(listener);
                if (!set.size) listeners.delete(key);
            };
        },
        [key]
    );
    return useSyncExternalStore(
        subscribe,
        () => progressByKey.get(key) ?? null,
        () => null
    );
}

type Shares = { situation: string; percentage: number }[];

/**
 * Índices públicos das turmas encerradas numa só consulta. O que já está no aparelho não é pedido;
 * a API devolve do banco o que outro aluno da turma já trouxe e só lê no SIGAA o que falta. Se
 * algo novo veio do SIGAA e a pessoa liberou o compartilhamento, o app o libera junto. `null` quando
 * a consulta falha: cada turma cai na consulta individual.
 */
export async function loadClosedStatistics(
    queryClient: QueryClient,
    registration: string,
    closed: readonly Classroom[]
): Promise<Map<string, Shares> | null> {
    const found = new Map<string, Shares>();
    const missing: string[] = [];
    for (const classroom of closed) {
        const { queryKey } = classroomStatisticsQueryOptions(classroom.id);
        const query = queryClient.getQueryCache().find<Shares>({ queryKey, exact: true });
        const cached = query?.state.data;
        // o parcial de mais de um dia volta à consulta: o docente pode ter consolidado
        if (cached?.length && !query?.isStaleByTime(statisticsStaleTime(cached)))
            found.set(classroom.id, cached);
        else missing.push(classroom.id);
    }
    if (!missing.length) return found;
    try {
        const rows = await queryClient.query(classroomsStatisticsQueryOptions(missing));
        let fromSigaa = 0;
        for (const row of rows) {
            if (!row.shares.length) continue;
            found.set(row.classroom_id, row.shares);
            queryClient.setQueryData(
                classroomStatisticsQueryOptions(row.classroom_id).queryKey,
                row.shares
            );
            if (row.source === 'sigaa') fromSigaa += 1;
        }
        // a turma que a API não conseguiu ler fica fora da resposta: só ela é tentada de novo
        const answered = new Set(rows.map((row) => row.classroom_id));
        for (const id of missing.filter((item) => !answered.has(item))) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- uma por vez: as turmas dividem a sessão do SIGAA
            const shares = await queryClient
                .query(classroomStatisticsQueryOptions(id))
                .catch(() => null);
            if (shares?.length) found.set(id, shares);
        }
        if (fromSigaa > 0 && settingsStore(registration).getSnapshot().shareStatistics) {
            void syncStatisticsSharing(true).catch(() => {});
        }
        return found;
    } catch {
        return null;
    }
}

/** Ids cujo dado no aparelho falta ou já está velho para a consulta individual. */
function notFresh(
    queryClient: QueryClient,
    ids: readonly string[],
    options: (id: string) => { queryKey: readonly unknown[]; staleTime?: unknown }
): string[] {
    return ids.filter((id) => {
        const { queryKey, staleTime } = options(id);
        const query = queryClient.getQueryCache().find({ queryKey, exact: true });
        if (!query || query.state.data === undefined) return true;
        return query.isStaleByTime(typeof staleTime === 'number' ? staleTime : 0);
    });
}

/**
 * Frequência e colegas (dados pessoais, lidos do SIGAA na hora e só devolvidos pela API) de todas
 * as turmas em duas consultas, em vez de uma por turma: a API lê a lista de turmas uma vez, não
 * uma por turma. Cada resposta vai para o cache da consulta individual, que segue como reserva
 * para a turma que faltar ou falhar. Nada disso sobe para o servidor.
 */
export async function prefetchPersonal(
    queryClient: QueryClient,
    classrooms: readonly Classroom[],
    withClassmates: boolean
): Promise<void> {
    const ids = classrooms.map((classroom) => classroom.id);
    const frequencies = notFresh(queryClient, ids, classroomFrequencyQueryOptions);
    if (frequencies.length > 1) {
        try {
            for (const row of await queryClient.query(
                classroomsFrequenciesQueryOptions(frequencies)
            )) {
                queryClient.setQueryData(
                    classroomFrequencyQueryOptions(row.classroom.id).queryKey,
                    row.frequency
                );
            }
        } catch {
            // cada turma cai na consulta individual
        }
    }
    if (!withClassmates) return;
    const members = notFresh(queryClient, ids, classroomMembersQueryOptions);
    if (members.length > 1) {
        try {
            for (const row of await queryClient.query(classroomsMembersQueryOptions(members))) {
                queryClient.setQueryData(
                    classroomMembersQueryOptions(row.classroom_id).queryKey,
                    row.members
                );
            }
        } catch {
            // idem
        }
    }
}

async function loadClassroom(
    queryClient: QueryClient,
    classroom: Classroom,
    withClassmates: boolean,
    statistics: Map<string, Shares> | null,
    signal?: AbortSignal
): Promise<YearClassroom & { incomplete: boolean; missingMembers: boolean }> {
    const frequency = await queryClient
        .query(classroomFrequencyQueryOptions(classroom.id))
        .catch(() => null);
    signal?.throwIfAborted();
    const members = withClassmates
        ? await queryClient
              // uma nova tentativa só: a tela de erro do SIGAA não passa insistindo
              .query({ ...classroomMembersQueryOptions(classroom.id), retry: 1 })
              .catch(() => null)
        : null;
    // gráfico público de situação: só existe com a turma encerrada e fica salvo para sempre
    const shares = classroom.current
        ? null
        : statistics
          ? (statistics.get(classroom.id) ?? null)
          : await queryClient
                .query(classroomStatisticsQueryOptions(classroom.id))
                .catch(() => null);
    return {
        cohortApproval: cohortApprovalRate(shares),
        incomplete: frequency === null || (withClassmates && members === null),
        missingMembers: withClassmates && members === null,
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
        grade: reportedGrade(classroom),
        schedule: classroom.schedule ?? null,
        lessons: frequency?.lessons ?? [],
        students: (members?.students ?? []).map((student) => ({
            key: student.registration,
            name: titleCase(student.name),
            photo: student.photo ?? null
        }))
    };
}

/** Taxa de aprovação das disciplinas do curso no Anuário (dado público); falha vira "sem dado". */
async function publicCourseMetrics(
    queryClient: QueryClient,
    user: UserProfile
): Promise<PublicCourseMetrics | null> {
    if (!user.course) return null;
    try {
        const summary = await queryClient.query(coursesIndicatorsSummaryQueryOptions);
        const metrics = summary.courses?.[String(user.course.id)]?.latest_metrics;
        return metrics
            ? {
                  approvalRate: metrics.disciplinas?.taxa_aprovacao ?? null,
                  year: metrics.ano
              }
            : null;
    } catch {
        return null;
    }
}

export async function loadWrapped(
    queryClient: QueryClient,
    user: UserProfile,
    period: WrappedPeriod,
    onProgress: (progress: WrappedProgress) => void,
    withClassmates = true,
    signal?: AbortSignal,
    options?: { concurrency?: number; yieldMs?: number }
): Promise<Wrapped> {
    const all = await queryClient.query(allClassroomsQueryOptions);
    signal?.throwIfAborted();
    const own = all.filter(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    // dado público do curso: busca junto com as turmas, em vez de esperar elas terminarem
    const publicMetrics = own.length ? publicCourseMetrics(queryClient, user) : null;
    let synced = 0;
    onProgress({ synced, total: own.length, grades_synced: true });
    const statistics = await loadClosedStatistics(
        queryClient,
        user.registration,
        own.filter((classroom) => !classroom.current)
    );
    signal?.throwIfAborted();
    await prefetchPersonal(queryClient, own, withClassmates);
    signal?.throwIfAborted();
    const classrooms = await mapWithLimit(
        own,
        options?.concurrency ?? WRAPPED_CONCURRENCY,
        async (classroom) => {
            signal?.throwIfAborted();
            const loaded = await loadClassroom(
                queryClient,
                classroom,
                withClassmates,
                statistics,
                signal
            );
            signal?.throwIfAborted();
            onProgress({ synced: ++synced, total: own.length, grades_synced: true });
            return loaded;
        },
        options?.yieldMs ?? 0
    );
    const today = nowInBrasilia().date;
    const courseProgress = estimateCourseProgress({
        workload: curriculumProgress(user.workload),
        classrooms: all
            .filter((classroom) => countsInWrapped(classroom))
            .map((classroom) => ({
                semester: classroom.semester,
                hours: classroom.subject.hours ?? null,
                grade: reportedGrade(classroom),
                current: classroom.current
            })),
        period
    });
    const metrics = await publicMetrics;
    const comparisons = buildComparisons({
        progress: courseProgress,
        minSemesters: user.min_semesters,
        grades: own.map((classroom) => reportedGrade(classroom)),
        period,
        metrics,
        cohorts: classrooms.map((item) => ({
            grade: item.grade,
            rate: item.cohortApproval ?? null,
            students: item.students.length
        }))
    });
    const wrapped = buildWrapped({
        period,
        today,
        courseProgress,
        comparisons,
        planned: plannedSlotLessons(
            classrooms.map(({ semester, schedule }) => ({ semester, schedule })),
            today
        ),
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
    signal?.throwIfAborted();
    return {
        ...wrapped,
        incomplete: classrooms.some((item) => item.incomplete),
        partialMembers: classrooms.some((item) => item.missingMembers),
        signature: classroomsSignature(own),
        audit: buildAudit({ today, listed: own, loaded: classrooms, metrics })
    };
}

/** Turmas e menções que entram no Wrapped: se mudar (nota nova, turma nova), o resultado salvo vale menos. */
export function classroomsSignature(classrooms: readonly Classroom[]) {
    return classrooms
        .map(
            (item) => `${item.id}|${item.grade ?? item.reported_grade ?? '-'}|${item.status ?? '-'}`
        )
        .toSorted()
        .join(';');
}

const CHECK_EVERY_MS = 10 * 60 * 1000;
const lastCheck = new WeakMap<Wrapped, number>();

/**
 * Verificação leve do resultado salvo: relê só a lista de turmas (uma consulta) e compara com o
 * resumo guardado. Se algo mudou, como uma menção lançada, o Wrapped é refeito em segundo plano
 * enquanto o salvo continua na tela. Sem mudança, nada é recalculado.
 */
export async function verifyWrapped(
    queryClient: QueryClient,
    user: UserProfile,
    period: WrappedPeriod,
    withClassmates: boolean,
    force = false
) {
    const key = [...wrappedQueryKey(user.registration, period.key), withClassmates] as const;
    const cached = queryClient.getQueryData<Wrapped>(key);
    if (cached?.signature === undefined) return false;
    const now = Date.now();
    if (!force && now - (lastCheck.get(cached) ?? 0) < CHECK_EVERY_MS) return false;
    lastCheck.set(cached, now);
    try {
        const all = await queryClient.query({
            ...allClassroomsQueryOptions,
            staleTime: force ? 0 : CHECK_EVERY_MS
        });
        const own = all.filter(
            (classroom) =>
                period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
        );
        if (!cached.incomplete && classroomsSignature(own) === cached.signature) return false;
        await queryClient.refetchQueries({ queryKey: key, exact: true });
        return true;
    } catch {
        return false;
    }
}

/** Marca o que já foi resgatado e oferece só os emblemas ainda não conquistados. */
export function withBadges(wrapped: Wrapped, registration: string): Wrapped {
    const claimed = badgesStore(registration).getSnapshot();
    const owned = new Set(Object.values(claimed).map((badge) => badge.key));
    const current = claimed[wrappedBadgeSource(wrapped.periodKey)];
    return {
        ...wrapped,
        badges: wrapped.unlockedPersonas
            .map((persona) => persona.key)
            .filter((key) => !owned.has(key))
            .map(badgeFor),
        badgeClaimed: current !== undefined,
        claimedBadge: current
    };
}

export const wrappedQueryKey = (registration: string, periodKey: string) =>
    ['wrapped', registration, periodKey] as const;

/** Períodos já encerrados não mudam mais: o resultado salvo vale sempre. O atual é refeito de tempos em tempos. */
const CURRENT_PERIOD_FRESH_MS = 6 * 60 * 60 * 1000;

function isClosedPeriod(period: WrappedPeriod, today = nowInBrasilia().date) {
    const last = period.semesters.at(-1);
    const end = last ? getSemester(last)?.classes.end : undefined;
    return end !== undefined && end < today;
}

/**
 * Consulta única da retrospectiva, usada pela tela e pelo preparo em segundo plano: assim os dois
 * dividem o mesmo andamento (barra de progresso) e o mesmo resultado, que fica salvo no cofre local
 * do aparelho junto com o cache de turmas e abre na hora nas vezes seguintes.
 */
export function wrappedQueryOptions(
    queryClient: QueryClient,
    user: UserProfile | null | undefined,
    period: WrappedPeriod,
    withClassmates: boolean,
    loadOptions?: { concurrency?: number; yieldMs?: number }
) {
    const registration = user?.registration ?? '';
    const key = progressKey(registration, period.key, withClassmates);
    return {
        queryKey: [...wrappedQueryKey(registration, period.key), withClassmates] as const,
        enabled: Boolean(user),
        queryFn: async ({ signal }: { signal: AbortSignal }) => {
            if (!user) throw new Error('Sessão indisponível.');
            try {
                return await loadWrapped(
                    queryClient,
                    user,
                    period,
                    (next) => setProgress(key, next),
                    withClassmates,
                    signal,
                    loadOptions
                );
            } finally {
                setProgress(key, null);
            }
        },
        staleTime: isClosedPeriod(period) ? Infinity : CURRENT_PERIOD_FRESH_MS,
        refetchOnWindowFocus: false,
        retry: false
    };
}

/**
 * Prepara o Wrapped em segundo plano com baixa concorrência usando o histórico já buscado.
 * Se já estiver salvo, completo e com as mesmas turmas/menções, não faz nenhuma requisição extra.
 */
export async function prepareWrappedInBackground(
    queryClient: QueryClient,
    user: UserProfile,
    period: WrappedPeriod,
    withClassmates: boolean,
    allClassrooms: readonly Classroom[],
    signal?: AbortSignal
): Promise<'empty' | 'cached' | 'cancelled' | 'updated'> {
    if (signal?.aborted) return 'cancelled';
    const own = allClassrooms.filter(
        (classroom) => period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
    );
    if (!own.length) return 'empty';
    const options = wrappedQueryOptions(queryClient, user, period, withClassmates, {
        concurrency: WRAPPED_BACKGROUND_CONCURRENCY,
        yieldMs: WRAPPED_BACKGROUND_YIELD_MS
    });
    const cached = queryClient.getQueryData<Wrapped>(options.queryKey);
    if (cached && !cached.incomplete && cached.signature === classroomsSignature(own)) {
        return 'cached';
    }
    const onAbort = () => {
        const query = queryClient.getQueryCache().find({ queryKey: options.queryKey, exact: true });
        // com o Wrapped aberto na tela, a consulta é dela também: segue até o fim
        if (query?.getObserversCount()) return;
        void queryClient.cancelQueries({ queryKey: options.queryKey, exact: true });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
        // o salvo já foi comparado acima e não serve: com o prazo normal, ele voltaria sem recalcular
        await queryClient.query({ ...options, staleTime: 0 });
        return signal?.aborted ? 'cancelled' : 'updated';
    } finally {
        signal?.removeEventListener('abort', onAbort);
    }
}

/**
 * A retrospectiva do período, calculada aqui no navegador. Reaproveita o cache das telas de
 * frequência e de colegas, por isso a segunda abertura é imediata. Nada sai do aparelho.
 */
const progressKey = (registration: string, period: string, withClassmates: boolean) =>
    JSON.stringify([registration, period, withClassmates]);

export function useWrapped(user: UserProfile, period?: WrappedPeriod): WrappedState {
    const queryClient = useQueryClient();
    const { wrappedClassmates } = useAppConfig();
    const chosen = useMemo(() => period ?? defaultWrappedPeriod(), [period]);
    const progress = useProgress(progressKey(user.registration, chosen.key, wrappedClassmates));
    const query = useQuery(wrappedQueryOptions(queryClient, user, chosen, wrappedClassmates));
    const hasData = Boolean(query.data);
    useEffect(() => {
        if (hasData) void verifyWrapped(queryClient, user, chosen, wrappedClassmates);
    }, [hasData, queryClient, user, chosen, wrappedClassmates]);
    const wrapped = useMemo(
        () => query.data && withBadges(query.data, user.registration),
        [query.data, user.registration]
    );
    return useMemo(() => {
        if (wrapped) return { status: 'success', wrapped };
        if (query.isError) return { status: 'error' };
        return { status: 'loading', progress };
    }, [wrapped, query.isError, progress]);
}

/** Prepara a retrospectiva em segundo plano, para o cartão abrir sem espera. */
export function useWrappedSummary(user: UserProfile | null | undefined, period?: WrappedPeriod) {
    const queryClient = useQueryClient();
    const { wrappedClassmates } = useAppConfig();
    const chosen = useMemo(() => period ?? defaultWrappedPeriod(), [period]);
    useQuery(wrappedQueryOptions(queryClient, user, chosen, wrappedClassmates));
}
