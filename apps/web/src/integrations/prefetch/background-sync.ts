import type { QueryClient, QueryExecuteOptions, QueryKey } from '@tanstack/react-query';

import type { UserProfile } from '#/queries/me';

import { prepareWrappedInBackground, type WrappedPeriod } from '#/lib/wrapped/model';
import {
    allClassroomsQueryOptions,
    classroomFrequencyQueryOptions,
    classroomMembersQueryOptions,
    classroomPostsQueryOptions,
    classroomStatisticsQueryOptions,
    classroomsFrequenciesQueryOptions,
    classroomsMembersQueryOptions,
    classroomsQueryOptions,
    classroomsStatisticsQueryOptions
} from '#/queries/classrooms';
import { ApiError } from '#/queries/errors';
import { internshipsQueryOptions } from '#/queries/internships';
import { latestNewsQueryOptions } from '#/queries/posts';

export type SyncOutcome =
    | 'updated'
    | 'cached'
    | 'cancelled'
    | 'authentication'
    | 'unavailable'
    | 'temporary';

/**
 * Deixa pronto, em segundo plano, o que o aluno vai abrir: a API busca no SIGAA na hora (nada fica
 * no servidor), então o app pede antes e guarda no aparelho. A ordem é pela urgência: a agenda do
 * dia (turmas atuais), o histórico, a frequência de cada turma, as notícias, postagens e pessoas.
 *
 * Um passo por vez: a sessão do SIGAA do aluno atende uma requisição de cada vez, e o que o aluno
 * abre na tela não pode ficar atrás de uma fila longa. Dado ainda fresco no cache nem vai à rede.
 */
export interface SyncStep {
    name: string;
    ms: number;
    ok: boolean;
    cached: boolean;
    outcome: SyncOutcome;
}

// pausa entre os passos: o pedido que o aluno faz na tela passa na frente
const GAP_MS = 250;
// três passos seguidos sem resposta: o SIGAA está fora, e insistir só pesa para todo mundo
const MAX_UNAVAILABLE = 3;

export const syncPause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        if (signal.aborted) {
            resolve();
            return;
        }
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        signal.addEventListener('abort', finish, { once: true });
    });

class Runner {
    readonly log: SyncStep[] = [];
    private halted = false;
    private unavailable = 0;

    constructor(
        private readonly queryClient: QueryClient,
        private readonly signal: AbortSignal
    ) {}

    get stopped() {
        return this.halted || this.signal.aborted;
    }

    async step<TData, TError, TQueryKey extends QueryKey>(
        name: string,
        options: QueryExecuteOptions<TData, TError, TData, TData, TQueryKey>
    ): Promise<TData | undefined> {
        if (this.signal.aborted || this.halted) return undefined;
        const query = this.queryClient
            .getQueryCache()
            .find<TData, TError>({ queryKey: options.queryKey, exact: true });
        const stale = options.staleTime;
        const fresh =
            query?.state.status === 'success' &&
            !query.isStaleByTime(
                typeof stale === 'function'
                    ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- mesma chave, achada por ela
                      stale(query as unknown as Parameters<typeof stale>[0])
                    : stale
            );
        const start = performance.now();
        try {
            // sem ninguém esperando na tela, uma tentativa basta: a próxima abertura tenta de novo
            const data = await this.queryClient.query(
                query?.isActive() ? options : { ...options, retry: false }
            );
            if (!fresh) this.unavailable = 0;
            this.log.push({
                name,
                ms: Math.round(performance.now() - start),
                ok: true,
                cached: fresh,
                outcome: this.signal.aborted ? 'cancelled' : fresh ? 'cached' : 'updated'
            });
            if (!fresh) await syncPause(GAP_MS, this.signal);
            return data;
        } catch (error) {
            const outcome: SyncOutcome = this.signal.aborted
                ? 'cancelled'
                : error instanceof ApiError && error.isUnauthorized
                  ? 'authentication'
                  : error instanceof ApiError && error.status === 502
                    ? 'unavailable'
                    : 'temporary';
            this.unavailable = outcome === 'unavailable' ? this.unavailable + 1 : 0;
            if (outcome === 'authentication' || this.unavailable >= MAX_UNAVAILABLE)
                this.halted = true;
            this.log.push({
                name,
                ms: Math.round(performance.now() - start),
                ok: false,
                cached: false,
                outcome
            });
            return this.signal.aborted || this.halted
                ? undefined
                : this.queryClient.getQueryData<TData>(options.queryKey);
        }
    }

    /** Os passos em sequência, um depois do outro. */
    async each<T>(items: readonly T[], run: (item: T) => Promise<unknown>) {
        await items.reduce<Promise<unknown>>(
            (previous, item) => previous.then(() => run(item)),
            Promise.resolve()
        );
    }
}

export interface WrappedSyncTarget {
    user: UserProfile;
    period: WrappedPeriod;
    withClassmates: boolean;
}

function missingIds(
    queryClient: QueryClient,
    ids: readonly string[],
    options: (id: string) => { queryKey: QueryKey; staleTime?: unknown }
): string[] {
    return ids.filter((id) => {
        const { queryKey, staleTime } = options(id);
        const query = queryClient.getQueryCache().find({ queryKey, exact: true });
        if (!query || query.state.data === undefined) return true;
        return query.isStaleByTime(typeof staleTime === 'number' ? staleTime : 0);
    });
}

export async function runBackgroundSync(
    queryClient: QueryClient,
    signal: AbortSignal,
    { internships = true, wrapped }: { internships?: boolean; wrapped?: WrappedSyncTarget } = {}
): Promise<SyncStep[]> {
    const runner = new Runner(queryClient, signal);
    // 1. o básico: a agenda do dia e Minhas Turmas
    const current = (await runner.step('turmas atuais', classroomsQueryOptions)) ?? [];
    const all = (await runner.step('histórico', allClassroomsQueryOptions)) ?? [];
    // 2. o que mais se abre: frequências em lote quando há mais de uma turma pendente
    const staleFreq = missingIds(
        queryClient,
        current.map((c) => c.id),
        classroomFrequencyQueryOptions
    );
    if (staleFreq.length > 1 && !runner.stopped) {
        const rows = await runner.step(
            'frequências (lote)',
            classroomsFrequenciesQueryOptions(staleFreq)
        );
        for (const row of rows ?? []) {
            queryClient.setQueryData(
                classroomFrequencyQueryOptions(row.classroom.id).queryKey,
                row.frequency
            );
        }
    }
    await runner.each(current, (classroom) =>
        runner.step(
            `frequência ${classroom.subject.code}`,
            classroomFrequencyQueryOptions(classroom.id)
        )
    );
    // 3. postagens (de onde saem as notícias da home) e pessoas das turmas atuais (em lote)
    await runner.each(current, (classroom) =>
        runner.step(`postagens ${classroom.subject.code}`, classroomPostsQueryOptions(classroom.id))
    );
    // montadas das postagens já salvas: não vão ao SIGAA de novo
    await runner.step('notícias', latestNewsQueryOptions);
    const staleMembers = missingIds(
        queryClient,
        current.map((c) => c.id),
        classroomMembersQueryOptions
    );
    if (staleMembers.length > 1 && !runner.stopped) {
        const rows = await runner.step(
            'pessoas (lote)',
            classroomsMembersQueryOptions(staleMembers)
        );
        for (const row of rows ?? []) {
            queryClient.setQueryData(
                classroomMembersQueryOptions(row.classroom_id).queryKey,
                row.members
            );
        }
    }
    await runner.each(current, (classroom) =>
        runner.step(`pessoas ${classroom.subject.code}`, classroomMembersQueryOptions(classroom.id))
    );
    // 4. os índices do último semestre encerrado em lote (não mudam mais: só na primeira vez)
    const last = all
        .filter((classroom) => !classroom.current)
        .map((classroom) => classroom.semester)
        .toSorted()
        .at(-1);
    const lastClosed = all.filter((item) => !item.current && item.semester === last);
    const staleStats = missingIds(
        queryClient,
        lastClosed.map((c) => c.id),
        classroomStatisticsQueryOptions
    );
    if (staleStats.length > 1 && !runner.stopped) {
        const rows = await runner.step(
            'índices (lote)',
            classroomsStatisticsQueryOptions(staleStats)
        );
        for (const row of rows ?? []) {
            if (!row.shares.length) continue;
            queryClient.setQueryData(
                classroomStatisticsQueryOptions(row.classroom_id).queryKey,
                row.shares
            );
        }
    }
    await runner.each(lastClosed, (classroom) =>
        runner.step(
            `índices ${classroom.subject.code}`,
            classroomStatisticsQueryOptions(classroom.id)
        )
    );
    // 5. Wrapped em segundo plano, reaproveitando tudo que já entrou no cache acima
    if (wrapped && !runner.stopped) {
        const start = performance.now();
        try {
            const status = await prepareWrappedInBackground(
                queryClient,
                wrapped.user,
                wrapped.period,
                wrapped.withClassmates,
                all,
                signal
            );
            runner.log.push({
                name: `wrapped ${wrapped.period.key}`,
                ms: Math.round(performance.now() - start),
                ok: status !== 'cancelled',
                cached: status === 'cached' || status === 'empty',
                outcome:
                    status === 'cancelled'
                        ? 'cancelled'
                        : status === 'updated'
                          ? 'updated'
                          : 'cached'
            });
        } catch {
            runner.log.push({
                name: `wrapped ${wrapped.period.key}`,
                ms: Math.round(performance.now() - start),
                ok: false,
                cached: false,
                outcome: signal.aborted ? 'cancelled' : 'temporary'
            });
        }
    }
    // 6. por último, o mural de estágios
    if (internships) await runner.step('estágios', internshipsQueryOptions);
    return runner.log;
}
