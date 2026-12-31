import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

export const OFFLINE_MESSAGE = 'Você está sem conexão com a internet.';

export function useOnline() {
    return useSyncExternalStore(
        (callback) => onlineManager.subscribe(callback),
        () => onlineManager.isOnline(),
        () => true
    );
}

/**
 * O celular congela o app em segundo plano e pode não entregar o aviso de que a rede voltou: ao
 * retomar, relê o estado em vez de continuar "sem conexão" até reabrir.
 */
export function watchConnection() {
    const read = () => {
        if (document.visibilityState === 'visible') onlineManager.setOnline(navigator.onLine);
    };
    read();
    document.addEventListener('visibilitychange', read);
    window.addEventListener('pageshow', read);
    return () => {
        document.removeEventListener('visibilitychange', read);
        window.removeEventListener('pageshow', read);
    };
}

/** Offline a falha é da conexão, não de quem deveria responder. */
export function useFailureMessage(message: string) {
    return useOnline() ? message : OFFLINE_MESSAGE;
}
