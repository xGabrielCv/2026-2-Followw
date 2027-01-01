import { flushLocalStorage } from '#/lib/local-storage';

const RELOAD_KEY = 'followw:chunk-reload';
const RELOAD_INTERVAL = 30_000;
const LEAVING_FOR = 30_000;
const SAVE_LIMIT = 1000;
const RELOAD_LIMIT = 5000;

/** Recarrega depois de o aparelho guardar o que acabou de mudar: a gravação cifrada não é imediata. */
export const reloadAfterSaving = (
    reload: () => void = () => window.location.reload(),
    save: () => Promise<void> = flushLocalStorage
) =>
    Promise.race([
        save().catch(() => {}),
        new Promise((resolve) => {
            setTimeout(resolve, SAVE_LIMIT);
        })
    ]).then(reload);

/**
 * Quando a recarga abaixo assume a falha, o Vite entrega `undefined` no lugar do arquivo. Quem o
 * pediu espera a página recarregar, em vez de desenhar a tela sem ele. Se ela não recarregar (a
 * pessoa estava saindo e desistiu), a falha segue, para não carregar sem fim.
 */
export const untilReload = <File>(
    file: File | undefined,
    limit = RELOAD_LIMIT
): File | Promise<File> =>
    file ??
    new Promise<File>((_, reject) => {
        setTimeout(() => reject(new Error('O arquivo não baixou')), limit);
    });

/** Após um deploy, chunks antigos somem: recarrega a página uma vez para pegar o build novo. */
export function reloadOnPreloadError(
    target: {
        addEventListener: (type: string, fn: (event: Event) => void) => void;
        removeEventListener: (type: string, fn: (event: Event) => void) => void;
        location: { reload: () => void };
    } = window,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = sessionStorageOrNull(),
    save: () => Promise<void> = flushLocalStorage
) {
    // sem storage (cookies bloqueados) não há como evitar um loop de recargas
    if (!storage) return () => {};
    let leftAt = Number.NEGATIVE_INFINITY;
    let reloading = false;
    const leaving = () => {
        leftAt = Date.now();
    };
    const handler = (event: Event) => {
        // a pessoa está indo para outro endereço e o Firefox cancela o que ainda baixava: recarregar aqui
        // cancelaria a saída dela. O erro para aqui porque o roteador também recarregaria a página
        if (reloading || Date.now() - leftAt < LEAVING_FOR) {
            event.preventDefault();
            return;
        }
        const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
        // já recarregou há pouco: deixa o erro seguir para a tela de erro, sem loop
        if (Date.now() - last < RELOAD_INTERVAL) return;
        event.preventDefault();
        reloading = true;
        storage.setItem(RELOAD_KEY, String(Date.now()));
        // o toque que pediu o arquivo pode ter acabado de guardar algo
        void reloadAfterSaving(() => target.location.reload(), save);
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
