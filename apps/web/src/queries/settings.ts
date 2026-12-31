import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useMemo, useSyncExternalStore } from 'react';

import { forgetShareKeys, rememberShareKeys, shareKeys } from '#/lib/author';
import { accountStore, flushLocalStorage, localAccount } from '#/lib/local-storage';
import { apiClient } from '#/queries/client';
import { meQueryOptions } from '#/queries/me';

/**
 * Configurações do aluno: ficam só neste navegador (por matrícula), pelo prazo de armazenamento
 * escolhido, contado da última alteração.
 * O servidor só fica sabendo do compartilhamento dos índices, e sem guardar quem compartilhou.
 */
export interface UserSettings {
    displayName?: string | null;
    profile?: { bio?: string; photo?: string | null };
    // matérias marcadas como concluídas à mão no fluxo
    completedSubjects?: string[];
    transcriptSubjects?: string[];
    // matriz escolhida pelo aluno para planejamento/simulação; ausente usa a automática
    curriculumMatrixId?: number;
    // índice da paleta escolhido para cada matéria na agenda
    subjectColors?: Record<string, number>;
    shareStatistics?: boolean;
    // "não compartilhar e não perguntar de novo"
    sharePromptDismissed?: boolean;
    // marco do último reenvio automático das estatísticas (ex.: "2026.2:98" ou "2026.1:closed")
    lastStatisticsShareKey?: string;
    // data ISO da última sincronização concluída (só neste navegador)
    lastStatisticsShareAt?: string;
    // identificador do último disparo global manual do admin já atendido
    lastStatisticsShareTriggerId?: string;
}

export type UserSettingsPatch = Partial<UserSettings>;

const EMPTY_SETTINGS: UserSettings = {};
const noopSubscribe = () => () => {};
const emptySnapshot = () => EMPTY_SETTINGS;

export const settingsStore = (registration: string) =>
    accountStore<UserSettings>(`settings:${registration}`, EMPTY_SETTINGS);

/** As configurações da conta logada; sem login, vazias. */
export function useUserSettings(): UserSettings {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const store = user ? settingsStore(user.registration) : null;
    return useSyncExternalStore(
        store?.subscribe ?? noopSubscribe,
        store?.getSnapshot ?? emptySnapshot,
        emptySnapshot
    );
}

/** Libera ou recolhe as estatísticas das turmas do aluno nos índices públicos. */
export async function syncStatisticsSharing(shared: boolean, includeClosing = false) {
    const account = localAccount();
    // cada turma liberada tem uma chave aleatória própria, guardada só aqui; sem ela ninguém desfaz
    const keys = shareKeys();
    const { data, error } = await apiClient.PUT('/me/statistics-sharing', {
        body: includeClosing ? { shared, keys, include_closing: true } : { shared, keys }
    });
    if (error || !data) throw new Error('Não foi possível mudar o compartilhamento');
    if (shared) rememberShareKeys(data.keys ?? {}, account);
    else forgetShareKeys(Object.keys(keys), account);
    return data;
}

/**
 * Ligar o compartilhamento responde na hora: o aparelho marca como ligado e a liberação das turmas
 * (que pode demorar, pois busca índices no SIGAA) segue em segundo plano. Se falhar, desliga de novo.
 */
async function enableSharingFast(registration: string, body: UserSettingsPatch) {
    const store = settingsStore(registration);
    const next: UserSettings = { ...store.getSnapshot(), ...body };
    store.set(next);
    await flushLocalStorage();
    void syncStatisticsSharing(true)
        .then(async (sharing) => {
            if (!sharing.pending && !body.lastStatisticsShareAt) {
                store.set({
                    ...store.getSnapshot(),
                    lastStatisticsShareAt: new Date().toISOString()
                });
                await flushLocalStorage();
            }
            return sharing;
        })
        .catch(async () => {
            const current = { ...store.getSnapshot(), shareStatistics: false };
            delete current.lastStatisticsShareKey;
            delete current.lastStatisticsShareAt;
            store.set(current);
            await flushLocalStorage();
        });
    return next;
}

export function useUpdateSettings() {
    const queryClient = useQueryClient();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    return useMutation({
        mutationFn: async ({ body }: { body: UserSettingsPatch }) => {
            if (!user) throw new Error('Entre na conta para salvar');
            if (body.shareStatistics === true) return enableSharingFast(user.registration, body);
            // só o compartilhamento passa pela API; o resto nunca sai do navegador
            if (body.shareStatistics === false) await syncStatisticsSharing(false);
            const store = settingsStore(user.registration);
            const next: UserSettings = { ...store.getSnapshot(), ...body };
            if (body.shareStatistics === false) {
                delete next.lastStatisticsShareKey;
                delete next.lastStatisticsShareAt;
                delete next.lastStatisticsShareTriggerId;
            }
            store.set(next);
            await flushLocalStorage();
            return next;
        },
        onSuccess: (_, { body }) => {
            // matérias concluídas mudam as recomendações; o compartilhamento, os índices
            if (body.completedSubjects || body.transcriptSubjects)
                void queryClient.invalidateQueries({ queryKey: ['get', '/public/subjects'] });
            if (body.shareStatistics !== undefined)
                void queryClient.invalidateQueries({
                    queryKey: ['get', '/public/subjects/{code}/outcomes']
                });
        }
    });
}

/** Matérias marcadas como concluídas à mão no fluxo. */
export function useCompletedSubjects() {
    const { completedSubjects, transcriptSubjects } = useUserSettings();
    const update = useUpdateSettings();
    const manualCodes = useMemo(() => new Set(completedSubjects ?? []), [completedSubjects]);
    const codes = useMemo(
        () => new Set([...manualCodes, ...(transcriptSubjects ?? [])]),
        [manualCodes, transcriptSubjects]
    );
    const toggle = async (code: string) => {
        const next = new Set(manualCodes);
        if (!next.delete(code)) next.add(code);
        await update.mutateAsync({ body: { completedSubjects: [...next].toSorted() } });
    };
    return { codes, manualCodes, toggle, pending: update.isPending, failed: update.isError };
}

/** Cor que o aluno escolheu para cada matéria na agenda (índice da paleta); sem ela, a automática. */
export function useSubjectColors() {
    const { subjectColors } = useUserSettings();
    const update = useUpdateSettings();
    const chosen = useMemo(() => subjectColors ?? {}, [subjectColors]);
    const setColor = (code: string, index: number | null) => {
        const next = { ...chosen };
        if (index == null) delete next[code];
        else next[code] = index;
        update.mutate({ body: { subjectColors: next } });
    };
    return { chosen, setColor, pending: update.isPending, failed: update.isError };
}
