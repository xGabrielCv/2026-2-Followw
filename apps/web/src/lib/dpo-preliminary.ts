import { useSyncExternalStore } from 'react';

import type { AppConfig } from '#/queries/app-config';

import { STORAGE_KEYS, localStorageRepository } from '#/lib/local-storage';

export const DPO_PRELIMINARY_MODES = ['padrao', 'incluir', 'fechados'] as const;
export type DpoPreliminaryMode = (typeof DPO_PRELIMINARY_MODES)[number];

export const DEFAULT_DPO_PRELIMINARY_MODE: DpoPreliminaryMode = 'padrao';

export const DPO_PRELIMINARY_LABELS: Record<DpoPreliminaryMode, string> = {
    padrao: 'Padrão do Followw',
    incluir: 'Incluir a prévia',
    fechados: 'Só anos fechados'
};

/** O padrão depende do painel: quem mostra escreve a descrição dele. */
export const DPO_PRELIMINARY_DESCRIPTIONS: Record<Exclude<DpoPreliminaryMode, 'padrao'>, string> = {
    incluir:
        'Mostra o ano mais novo antes do fechamento: o 2º semestre ainda é parcial, e a evasão vem do último ano fechado.',
    fechados: 'Deixa a prévia de fora e usa só os anos que a UnB já fechou.'
};

export function isDpoPreliminaryMode(value: unknown): value is DpoPreliminaryMode {
    return DPO_PRELIMINARY_MODES.some((item) => item === value);
}

export function readDpoPreliminaryMode(): DpoPreliminaryMode {
    const stored = localStorageRepository.get(STORAGE_KEYS.DPO_PRELIMINARY);
    return isDpoPreliminaryMode(stored) ? stored : DEFAULT_DPO_PRELIMINARY_MODE;
}

const listeners = new Set<() => void>();

export function subscribeDpoPreliminaryMode(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function saveDpoPreliminaryMode(mode: DpoPreliminaryMode): void {
    if (mode === DEFAULT_DPO_PRELIMINARY_MODE) {
        localStorageRepository.remove(STORAGE_KEYS.DPO_PRELIMINARY);
    } else {
        localStorageRepository.set(STORAGE_KEYS.DPO_PRELIMINARY, mode);
    }
    for (const listener of listeners) listener();
}

export function useDpoPreliminaryMode(): DpoPreliminaryMode {
    return useSyncExternalStore(
        subscribeDpoPreliminaryMode,
        readDpoPreliminaryMode,
        () => DEFAULT_DPO_PRELIMINARY_MODE
    );
}

export function resolveEffectiveDpoPreliminary(
    mode: DpoPreliminaryMode,
    config: Pick<AppConfig, 'flags' | 'entry'> | undefined
): boolean {
    if (config?.flags?.dpo_preliminar === false) return false;
    if (mode === 'incluir') return true;
    if (mode === 'fechados') return false;
    return config?.entry?.dpo_preliminar_padrao !== 'fechados';
}

export function preliminaryQueryParam(mode: DpoPreliminaryMode): boolean | undefined {
    if (mode === 'incluir') return true;
    if (mode === 'fechados') return false;
    return undefined;
}
