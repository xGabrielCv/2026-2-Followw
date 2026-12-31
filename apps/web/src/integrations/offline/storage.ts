import type { Query, QueryClient } from '@tanstack/react-query';

import { noop } from '@tanstack/react-query';
import {
    persistQueryClient,
    persistQueryClientSave,
    type PersistedClient,
    type Persister
} from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';

import { accountSnapshot, cacheOwner, profileOwner } from '#/integrations/offline/account-cache';
import { PAGES_CACHE_PREFIX, pagesCacheName } from '#/integrations/offline/pages-cache';
import { localStorageRepository } from '#/lib/local-storage';
import { openLocal, sealLocal, retentionDays } from '#/lib/local-vault';
import { meQueryOptions } from '#/queries/me';
import { isRecommendationsKey } from '#/queries/recommendations';
import { credentialsQueryOptions } from '#/queries/restaurant-account';

const CARD_PATH = credentialsQueryOptions('').queryKey[1];

// também é o gcTime das queries no navegador, senão a query sai do cache antes de vencer no disco
export const PERSIST_MAX_AGE = 400 * 24 * 60 * 60 * 1000;
export function localRetentionMs() {
    return (
        retentionDays(typeof window === 'undefined' ? undefined : window.localStorage) * 86400_000
    );
}
const RESTORE_TIMEOUT_MS = 3_000;

// cifrar o cache inteiro custa bateria no celular: no máximo uma gravação por segundo
const WRITE_INTERVAL_MS = 1_000;
// a configuração é relida a cada 15 s e quase nunca muda: só a data nova espera mais para ir ao disco
const DATES_INTERVAL_MS = 5 * 60_000;

type SavedQueries = PersistedClient['clientState']['queries'];

/** Os dois instantâneos levariam ao disco os mesmos dados? (`dates`: e com as mesmas datas?) */
const sameContent = (a: SavedQueries, b: SavedQueries, dates: boolean) =>
    a.length === b.length &&
    a.every(({ queryHash, state }, index) => {
        const other = b[index];
        return (
            queryHash === other.queryHash &&
            state.data === other.state.data &&
            state.isInvalidated === other.state.isInvalidated &&
            (!dates || state.dataUpdatedAt === other.state.dataUpdatedAt)
        );
    });

// sem IndexedDB (SSR) não há persistência
interface EncryptedPersister extends Persister {
    /** Aguarda o que está para gravar, sem esperar o intervalo; com a gravação pausada, descarta. */
    settle: () => Promise<void>;
}
export function encryptedQueryPersister(
    identity: () => string | null | undefined = () => undefined,
    beforeOfflineRestore: () => void = noop,
    canWrite: () => boolean = () => true
): EncryptedPersister {
    let generation = 0;
    let writing = Promise.resolve();
    let draining = false;
    let unreadable = false;
    const key = 'followw-query-cache';
    const publicKey = 'followw-public-query-cache';
    // Entre uma gravação e outra, só o instantâneo mais novo espera (um por destino, para o cache
    // público não descartar o da conta); os do meio não valem a cifragem.
    const pending = new Map<string, PersistedClient>();
    const written = new Map<string, { buster: string; queries: SavedQueries; at: number }>();
    let lastWrite = -Infinity;
    let rushing = 0;
    let hurry: () => void = noop;

    async function write(target: string, client: PersistedClient) {
        const current = generation;
        if (unreadable || !canWrite()) return;
        const snapshot = target === key ? client : accountSnapshot(client, null, true);
        const buster = cacheBuster();
        // começar ou terminar uma busca sem dado novo também avisa: aí não há o que regravar
        const { queries } = snapshot.clientState;
        const last = written.get(target);
        const datesDue = !last || Date.now() - last.at >= DATES_INTERVAL_MS;
        if (last?.buster === buster && sameContent(last.queries, queries, datesDue)) return;
        lastWrite = performance.now();
        const sealed = await sealLocal(
            {
                ...snapshot,
                buster,
                clientState: {
                    ...snapshot.clientState,
                    mutations: [],
                    // oxlint-disable-next-line oxc/no-map-spread -- o estado em memória conserva a falha
                    queries: snapshot.clientState.queries.map((query) => ({
                        ...query,
                        state: {
                            ...query.state,
                            status: 'success',
                            fetchStatus: 'idle',
                            error: null,
                            fetchFailureReason: null,
                            fetchFailureCount: 0,
                            ...(query.queryKey[1] === CARD_PATH ? { isInvalidated: false } : {})
                        }
                    }))
                }
            },
            'query-cache'
        );
        if (current !== generation) return;
        await set(target, sealed);
        if (current === generation) written.set(target, { buster, queries, at: Date.now() });
    }

    /** O que falta para o intervalo; `hurry` encerra a espera (logout, troca de conta, app fechando). */
    async function interval() {
        const left = lastWrite + WRITE_INTERVAL_MS - performance.now();
        if (left <= 0 || rushing > 0) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve) => {
            timer = setTimeout(resolve, left);
            hurry = resolve;
        });
        clearTimeout(timer);
        hurry = noop;
    }

    /** Grava já o que esperava o intervalo e aguarda terminar. */
    async function flush() {
        rushing++;
        hurry();
        try {
            await writing;
        } finally {
            rushing--;
        }
    }

    async function drain() {
        draining = true;
        try {
            /* oxlint-disable eslint/no-await-in-loop -- uma gravação de cada vez */
            while (pending.size > 0) {
                await interval();
                const batch = new Map(pending);
                pending.clear();
                for (const [target, client] of batch) await write(target, client).catch(noop);
            }
            /* oxlint-enable eslint/no-await-in-loop */
        } finally {
            draining = false;
        }
    }

    return {
        persistClient: (client) => {
            if (!canWrite()) return Promise.resolve();
            pending.set(cacheOwner(client) ? key : publicKey, client);
            if (!draining) writing = drain();
            return writing;
        },
        restoreClient: async (): Promise<PersistedClient | undefined> => {
            const current = generation;
            try {
                const saved = (await get<unknown>(key)) ?? (await get<unknown>(publicKey));
                if (!saved) return undefined;
                const value: unknown =
                    typeof saved === 'string' && saved.startsWith('v1.')
                        ? await openLocal(saved, 'query-cache')
                        : typeof saved === 'string'
                          ? JSON.parse(saved)
                          : saved;
                if (
                    !value ||
                    typeof value !== 'object' ||
                    !('clientState' in value) ||
                    !('timestamp' in value)
                )
                    throw new Error('Cache inválido');
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- contrato persistido é validado também pelo TanStack
                const client = value as PersistedClient;
                client.clientState.queries = client.clientState.queries.filter(
                    (query) => Date.now() - query.state.dataUpdatedAt < localRetentionMs()
                );
                client.clientState.mutations = [];
                if (current !== generation) return undefined;
                if (!(typeof saved === 'string' && saved.startsWith('v1.'))) {
                    const sealed = await sealLocal(client, 'query-cache');
                    if (current !== generation) return undefined;
                    await set(key, sealed);
                }
                if (current !== generation) return undefined;
                const online = typeof navigator === 'undefined' || navigator.onLine;
                const owner = identity();
                const restored = accountSnapshot(client, owner, online);
                if (
                    !online &&
                    !owner &&
                    cacheOwner(restored) &&
                    client.buster === cacheBuster() &&
                    Date.now() - client.timestamp <= localRetentionMs()
                )
                    beforeOfflineRestore();
                return restored;
            } catch {
                unreadable = true;
                return undefined;
            }
        },
        removeClient: async () => {
            generation++;
            pending.clear();
            await flush();
            written.clear();
            unreadable = false;
            await Promise.all([del(key), del(publicKey)]);
        },
        settle: flush
    };
}

let persister = typeof indexedDB === 'undefined' ? null : encryptedQueryPersister();
const persisters = new WeakMap<QueryClient, EncryptedPersister>();
const pausedClients = new WeakSet<QueryClient>();

const cacheBuster = () =>
    `${import.meta.env.VITE_QUERY_CACHE_BUSTER ?? 'dev'}:${localStorageRepository.get<number>('cache-epoch') ?? 0}`;

function accountPersister(queryClient: QueryClient) {
    if (typeof indexedDB === 'undefined') return null;
    let current = persisters.get(queryClient);
    if (!current) {
        current = encryptedQueryPersister(
            () => {
                const user = queryClient.getQueryData(meQueryOptions.queryKey);
                return user === undefined ? undefined : profileOwner(user);
            },
            () => queryClient.removeQueries({ queryKey: meQueryOptions.queryKey, exact: true }),
            () => !pausedClients.has(queryClient)
        );
        persisters.set(queryClient, current);
    }
    persister = current;
    return current;
}

export async function withPausedOfflineWrites<T>(
    queryClient: QueryClient,
    task: () => Promise<T>
): Promise<T> {
    const current = accountPersister(queryClient);
    pausedClients.add(queryClient);
    try {
        await current?.settle();
        return await task();
    } finally {
        pausedClients.delete(queryClient);
        if (current)
            void persistQueryClientSave({
                queryClient,
                persister: current,
                buster: cacheBuster(),
                dehydrateOptions: {
                    shouldDehydrateQuery: (query) => shouldPersistQuery(query),
                    shouldDehydrateMutation: () => false
                }
            }).catch(noop);
    }
}

export async function restoreAccountCache(queryClient: QueryClient) {
    const saved = await accountPersister(queryClient)?.restoreClient();
    if (saved?.buster === cacheBuster() && Date.now() - saved.timestamp <= localRetentionMs()) {
        const { hydrate } = await import('@tanstack/react-query');
        hydrate(queryClient, saved.clientState);
    }
}

const isSupportKey = (key: readonly unknown[]) =>
    typeof key[1] === 'string' && key[1].startsWith('/support');

// sem isso, query sem uso (ex.: cardápio de semana antiga) é salva de novo a cada sessão e nunca sai
export function shouldPersistQuery(query: Query, now = Date.now()) {
    return (
        !isRecommendationsKey(query.queryKey) &&
        // monitor de vagas: uma cópia antiga esconderia o que o painel acabou de mudar
        query.queryKey[0] !== 'seat-monitor' &&
        query.queryKey[1] !== '/me/institutional-evaluation' &&
        // chamados: a chave secreta vai nos parâmetros da consulta e o texto não precisa de cópia no cache
        !isSupportKey(query.queryKey) &&
        query.state.data !== undefined &&
        now - query.state.dataUpdatedAt < localRetentionMs()
    );
}

/** Restaura o cache salvo no IndexedDB (avisando em `onRestored`) e salva cada mudança; devolve a função que para de salvar. */
export function persistQueryCache(queryClient: QueryClient, onRestored: () => void = noop) {
    const current = accountPersister(queryClient);
    if (!current) {
        onRestored();
        return noop;
    }
    const options = {
        queryClient,
        persister: current,
        maxAge: localRetentionMs(),
        buster: cacheBuster(),
        dehydrateOptions: {
            shouldDehydrateQuery: (query: Query) => shouldPersistQuery(query),
            shouldDehydrateMutation: () => false
        }
    };
    const [unsubscribe, restoring] = persistQueryClient(options);
    // ao sair da tela o sistema pode encerrar a página: o que esperava o intervalo vai logo
    const leaving = () => {
        if (document.visibilityState === 'hidden') void current.settle();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', leaving);
    let stopped = false;
    // falha ao restaurar já descarta o cache salvo; IndexedDB travado (ex.: exclusão pendente
    // noutra aba) não pode prender o app sem dados: depois do limite, segue pela rede
    let done = false;
    const finish = () => {
        if (done) return;
        done = true;
        onRestored();
    };
    const timer = setTimeout(finish, RESTORE_TIMEOUT_MS);
    restoring.catch(noop).finally(() => {
        clearTimeout(timer);
        if (stopped) return;
        finish();
        if (!stopped) void persistQueryClientSave(options).catch(noop);
    });
    return () => {
        stopped = true;
        clearTimeout(timer);
        if (typeof document !== 'undefined')
            document.removeEventListener('visibilitychange', leaving);
        unsubscribe();
    };
}

async function deletePageCaches(keep?: string) {
    const names = await caches.keys();
    await Promise.all(
        names
            .filter((name) => name.startsWith(PAGES_CACHE_PREFIX) && name !== keep)
            .map((name) => caches.delete(name))
    );
}

let pageGeneration = 0;
let warming: Promise<void> | undefined;

async function cachePage(cache: Cache, url: string, generation: number) {
    if (await cache.match(url)) return;
    // oxlint-disable-next-line no-restricted-globals -- baixa o HTML da própria página, não a API
    const response = await fetch(url, { credentials: 'omit' });
    // navegação não aceita resposta redirecionada (ex.: /perfil → /login)
    if (generation === pageGeneration && response.ok && !response.redirected)
        await cache.put(url, response);
}

/** Baixa para o cache do SW as páginas principais que faltam e apaga os caches de builds antigos. */
export async function warmPages(_loggedIn: boolean) {
    if (warming) return warming;
    const generation = pageGeneration;
    const task = (async () => {
        const current = pagesCacheName(import.meta.env.VITE_BUILD_ID ?? 'dev');
        const cache = await caches.open(current);
        const urls = ['/', '/ru', '/turmas', '/login'];
        await Promise.allSettled(urls.map((url) => cachePage(cache, url, generation)));
        const complete = (await Promise.all(urls.map((url) => cache.match(url)))).every(Boolean);
        if (generation === pageGeneration && complete) await deletePageCaches(current);
    })();
    warming = task;
    try {
        await task;
    } finally {
        if (warming === task) warming = undefined;
    }
}

/** Apaga do dispositivo os dados da API e o HTML das páginas, que também traz dados do SSR. */
export async function clearOfflineData() {
    pageGeneration++;
    warming = undefined;
    localStorageRepository.set(
        'cache-epoch',
        (localStorageRepository.get<number>('cache-epoch') ?? 0) + 1
    );
    await Promise.all([
        persister?.removeClient(),
        typeof caches !== 'undefined' && deletePageCaches()
    ]);
}
