import { readLayoutMode, subscribeLayoutMode, type LayoutMode } from '#/lib/layout';
import { STORAGE_KEYS, STORAGE_PREFIX, localStorageRepository } from '#/lib/local-storage';

/** Proporção da tela por visualização: muda a fonte raiz sem mexer no zoom do navegador. */
export const SCALE = {
    min: 75,
    max: 120,
    step: 5,
    presets: [80, 85, 90, 95, 100, 110] as const
};

export type ScaleByMode = Record<LayoutMode, number>;
export type ScaleOverrides = Partial<ScaleByMode>;

export const BUILTIN_SCALE_DEFAULTS: ScaleByMode = {
    auto: 90,
    mobile: 85,
    desktop: 100
};

const MODES: LayoutMode[] = ['auto', 'mobile', 'desktop'];

const valid = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    Number.isFinite(value) &&
    value >= SCALE.min &&
    value <= SCALE.max;

export const clampScale = (value: number): number =>
    Math.max(SCALE.min, Math.min(SCALE.max, Math.round(value)));

const listeners = new Set<() => void>();

export function subscribeScale(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

let cachedOverridesKey = '';
let cachedOverrides: ScaleOverrides = {};
let cachedDefaultsKey = '';
let cachedDefaults: ScaleByMode = BUILTIN_SCALE_DEFAULTS;

function readScaleRecord(key: string): ScaleOverrides {
    const stored = localStorageRepository.get(key);
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
    const record = new Map<string, unknown>(Object.entries(stored));
    const result: ScaleOverrides = {};
    for (const mode of MODES) {
        const value = record.get(mode);
        if (valid(value)) result[mode] = value;
    }
    return result;
}

/** As escolhas da pessoa por modo de visualização (neste navegador). */
export function chosenScales(): ScaleOverrides {
    const parsed = readScaleRecord(STORAGE_KEYS.SCALE);
    const key = `${parsed.auto ?? ''}:${parsed.mobile ?? ''}:${parsed.desktop ?? ''}`;
    if (key !== cachedOverridesKey) {
        cachedOverridesKey = key;
        cachedOverrides = Object.freeze(parsed);
    }
    return cachedOverrides;
}

export function chosenScale(mode: LayoutMode = readLayoutMode()): number | null {
    return chosenScales()[mode] ?? null;
}

export function defaultScales(): ScaleByMode {
    const stored = readScaleRecord(STORAGE_KEYS.SCALE_DEFAULT);
    const auto = stored.auto ?? BUILTIN_SCALE_DEFAULTS.auto;
    const mobile = stored.mobile ?? BUILTIN_SCALE_DEFAULTS.mobile;
    const desktop = stored.desktop ?? BUILTIN_SCALE_DEFAULTS.desktop;
    const key = `${auto}:${mobile}:${desktop}`;
    if (key !== cachedDefaultsKey) {
        cachedDefaultsKey = key;
        cachedDefaults = Object.freeze({ auto, mobile, desktop });
    }
    return cachedDefaults;
}

export function defaultScale(mode: LayoutMode = readLayoutMode()): number {
    return defaultScales()[mode];
}

export function scaleForMode(mode: LayoutMode): number {
    return chosenScale(mode) ?? defaultScale(mode);
}

export const currentScale = () => scaleForMode(readLayoutMode());

function apply(): void {
    const scale = currentScale();
    if (typeof document !== 'undefined') {
        document.documentElement.style.fontSize = scale === 100 ? '' : `${scale}%`;
    }
    for (const listener of listeners) listener();
}

export function saveScale(scale: number | null, mode: LayoutMode = readLayoutMode()): void {
    const current: ScaleOverrides = { ...chosenScales() };
    if (scale === null) delete current[mode];
    else current[mode] = clampScale(scale);
    if (Object.keys(current).length === 0) localStorageRepository.remove(STORAGE_KEYS.SCALE);
    else localStorageRepository.set(STORAGE_KEYS.SCALE, current);
    apply();
}

export function resetAllScales(): void {
    localStorageRepository.remove(STORAGE_KEYS.SCALE);
    apply();
}

export function saveDefaultScales(scales: ScaleByMode): void {
    localStorageRepository.set(STORAGE_KEYS.SCALE_DEFAULT, {
        auto: clampScale(scales.auto),
        mobile: clampScale(scales.mobile),
        desktop: clampScale(scales.desktop)
    });
    apply();
}

subscribeLayoutMode(apply);

// Roda no <head> antes da hidratação, para a tela não mudar de tamanho depois de aparecer.
export const scaleScript = `(() => {
    const read = (key) => {
        try { return JSON.parse(localStorage.getItem('${STORAGE_PREFIX}' + key)); } catch {}
    };
    const rawMode = read('${STORAGE_KEYS.LAYOUT}');
    const mode = rawMode === 'mobile' || rawMode === 'desktop' ? rawMode : 'auto';
    const base = ${JSON.stringify(BUILTIN_SCALE_DEFAULTS)};
    const custom = read('${STORAGE_KEYS.SCALE}');
    const defaults = read('${STORAGE_KEYS.SCALE_DEFAULT}');
    const pick = (src) => src && typeof src === 'object' ? src[mode] : undefined;
    const scale = pick(custom) ?? pick(defaults) ?? base[mode];
    if (scale >= ${SCALE.min} && scale <= ${SCALE.max} && scale !== 100)
        document.documentElement.style.fontSize = scale + '%';
})();`;
