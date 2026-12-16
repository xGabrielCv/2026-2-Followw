import { STORAGE_KEYS, STORAGE_PREFIX, localStorageRepository } from '#/lib/local-storage';

/** Proporção da tela: muda o tamanho da fonte raiz, e o app inteiro se rearranja junto. */
export const SCALE = { min: 80, max: 120, step: 5 };

const valid = (value: unknown): value is number =>
    typeof value === 'number' && value >= SCALE.min && value <= SCALE.max;

const listeners = new Set<() => void>();

export function subscribeScale(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** A escolha da pessoa; sem ela, a proporção padrão definida pelo painel. */
export function chosenScale(): number | null {
    const stored = localStorageRepository.get(STORAGE_KEYS.SCALE);
    return valid(stored) ? stored : null;
}

export function defaultScale(): number {
    const stored = localStorageRepository.get(STORAGE_KEYS.SCALE_DEFAULT);
    return valid(stored) ? stored : 100;
}

export const currentScale = () => chosenScale() ?? defaultScale();

function apply(): void {
    const scale = currentScale();
    document.documentElement.style.fontSize = scale === 100 ? '' : `${scale}%`;
    for (const listener of listeners) listener();
}

export function saveScale(scale: number | null): void {
    if (scale === null) localStorageRepository.remove(STORAGE_KEYS.SCALE);
    else localStorageRepository.set(STORAGE_KEYS.SCALE, scale);
    apply();
}

export function saveDefaultScale(scale: number): void {
    localStorageRepository.set(STORAGE_KEYS.SCALE_DEFAULT, scale);
    apply();
}

// Roda no <head> antes da hidratação, para a tela não mudar de tamanho depois de aparecer.
export const scaleScript = `(() => {
    const read = (key) => {
        try { return JSON.parse(localStorage.getItem('${STORAGE_PREFIX}' + key)); } catch {}
    };
    const scale = read('${STORAGE_KEYS.SCALE}') ?? read('${STORAGE_KEYS.SCALE_DEFAULT}');
    if (scale >= ${SCALE.min} && scale <= ${SCALE.max} && scale !== 100)
        document.documentElement.style.fontSize = scale + '%';
})();`;
