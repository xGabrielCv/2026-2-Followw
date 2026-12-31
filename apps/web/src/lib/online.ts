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

function readConnection() {
    if (document.visibilityState === 'visible') onlineManager.setOnline(navigator.onLine);
}

/**
 * O celular congela o app em segundo plano e pode não entregar o aviso de que a rede voltou: ao
 * retomar, relê o estado em vez de continuar "sem conexão" até reabrir.
 */
export function watchConnection() {
    readConnection();
    document.addEventListener('visibilitychange', readConnection);
    window.addEventListener('pageshow', readConnection);
    return () => {
        document.removeEventListener('visibilitychange', readConnection);
        window.removeEventListener('pageshow', readConnection);
    };
}

/** Offline a falha é da conexão, não de quem deveria responder. */
export function useFailureMessage(message: string) {
    return useOnline() ? message : OFFLINE_MESSAGE;
}
