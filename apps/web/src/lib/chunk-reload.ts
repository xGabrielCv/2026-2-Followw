const RELOAD_KEY = 'followw:chunk-reload';
const RELOAD_INTERVAL = 30_000;
const LEAVING_FOR = 30_000;

/** Após um deploy, chunks antigos somem: recarrega a página uma vez para pegar o build novo. */
export function reloadOnPreloadError(
    target: {
        addEventListener: (type: string, fn: (event: Event) => void) => void;
        removeEventListener: (type: string, fn: (event: Event) => void) => void;
        location: { reload: () => void };
    } = window,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = sessionStorageOrNull()
) {
    // sem storage (cookies bloqueados) não há como evitar um loop de recargas
    if (!storage) return () => {};
    let leftAt = Number.NEGATIVE_INFINITY;
    const leaving = () => {
        leftAt = Date.now();
    };
    const handler = (event: Event) => {
        // a pessoa está indo para outro endereço e o Firefox cancela o que ainda baixava: recarregar aqui
        // cancelaria a saída dela. O erro para aqui porque o roteador também recarregaria a página
        if (Date.now() - leftAt < LEAVING_FOR) {
            event.preventDefault();
            return;
        }
        const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
        // já recarregou há pouco: deixa o erro seguir para a tela de erro, sem loop
        if (Date.now() - last < RELOAD_INTERVAL) return;
        event.preventDefault();
        storage.setItem(RELOAD_KEY, String(Date.now()));
        target.location.reload();
    };
    target.addEventListener('beforeunload', leaving);
    target.addEventListener('vite:preloadError', handler);
    return () => {
        target.removeEventListener('beforeunload', leaving);
        target.removeEventListener('vite:preloadError', handler);
    };
}

function sessionStorageOrNull() {
    try {
        return sessionStorage;
    } catch {
        return null;
    }
}
