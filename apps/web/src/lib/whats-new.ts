import { STORAGE_KEYS, storedValue } from '#/lib/local-storage';

/** A chave do aviso que o aluno escolheu não ver de novo: muda a cada versão ou texto novo. */
export const whatsNewSeen = storedValue<{ key?: string }>(STORAGE_KEYS.WHATS_NEW, {});

let requested = 0;
const listeners = new Set<() => void>();
let open = false;
const openListeners = new Set<() => void>();

/** Pedido manual (Perfil → "O que há de novo"): abre mesmo com o pop-up desligado ou dispensado. */
export const whatsNewRequest = {
    request: () => {
        requested += 1;
        for (const listener of listeners) listener();
    },
    getSnapshot: () => requested,
    getServerSnapshot: () => 0,
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }
};

/** Enquanto o aviso está aberto, o convite de avaliação espera para não empilhar pop-ups. */
export const whatsNewOpen = {
    set: (value: boolean) => {
        if (open === value) return;
        open = value;
        for (const listener of openListeners) listener();
    },
    getSnapshot: () => open,
    getServerSnapshot: () => false,
    subscribe: (listener: () => void) => {
        openListeners.add(listener);
        return () => void openListeners.delete(listener);
    }
};

/** Mostrar sozinho ao abrir o site: ligado e ainda não dispensado, ou forçado. */
export function shouldAutoShow(
    notice: { display: 'off' | 'normal' | 'forced' | 'test'; key: string } | null | undefined,
    seenKey: string | undefined
): boolean {
    if (!notice || notice.display === 'off') return false;
    return notice.display === 'forced' || notice.display === 'test' || notice.key !== seenKey;
}
