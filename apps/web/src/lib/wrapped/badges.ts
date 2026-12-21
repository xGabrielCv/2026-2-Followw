import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

import { PERSONA_STYLES, personaSrc } from '#/components/wrapped/PersonaArt';
import { accountStore } from '#/lib/local-storage';

import type { OwnedBadge, PersonaKey, WrappedBadge } from './types';

import { PERSONAS, previewPersona } from './personas';

/** Emblemas resgatados por Wrapped (`wrapped-<período>`). Ficam só neste navegador, cifrados. */
export type ClaimedBadges = Record<string, OwnedBadge>;

const EMPTY: ClaimedBadges = {};

export const badgesStore = (registration: string) =>
    accountStore<ClaimedBadges>(`wrapped-badges:${registration}`, EMPTY);

export const wrappedBadgeSource = (periodKey: string) => `wrapped-${periodKey}`;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as chaves de PERSONAS são exatamente as PersonaKey
const PERSONA_KEYS = Object.keys(PERSONAS) as PersonaKey[];

/** O catálogo é derivado das personalidades: nome, descrição e arte vêm do código, sem servidor. */
export function badgeFor(key: PersonaKey): WrappedBadge {
    const persona = previewPersona(key);
    const art = personaSrc(key, 'black');
    return {
        key,
        name: persona.title,
        description: persona.description,
        imageUrl: art,
        iconUrl: art,
        color: `var(--color-wrapped-${PERSONA_STYLES[key].cardToken})`
    };
}

export const badgeCatalog = (): WrappedBadge[] => PERSONA_KEYS.map((key) => badgeFor(key));

export function validClaimed(value: unknown): value is ClaimedBadges {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return Object.values(value).every(
        (badge) =>
            typeof badge === 'object' &&
            badge !== null &&
            'key' in badge &&
            typeof badge.key === 'string' &&
            'claimedAt' in badge &&
            typeof badge.claimedAt === 'string'
    );
}

const noSubscribe = () => () => {};
const noBadges = () => EMPTY;

/** Todos os emblemas resgatados pela pessoa, do mais novo ao mais antigo. */
export function useOwnedBadges(registration: string | undefined): OwnedBadge[] {
    const store = registration ? badgesStore(registration) : null;
    const claimed = useSyncExternalStore(
        store?.subscribe ?? noSubscribe,
        store?.getSnapshot ?? noBadges,
        noBadges
    );
    return Object.values(claimed).toSorted((a, b) => b.claimedAt.localeCompare(a.claimedAt));
}

/**
 * Resgata o emblema do Wrapped no aparelho: grava na hora, sem pedido ao servidor.
 * O resgate é um por Wrapped; um emblema já resgatado não aparece de novo.
 */
export function useClaimWrappedBadge(onClaimed?: (badge: OwnedBadge) => void) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({
            body
        }: {
            body: { badge: string; registration: string; periodKey: string };
        }): Promise<OwnedBadge> => {
            const store = badgesStore(body.registration);
            const source = wrappedBadgeSource(body.periodKey);
            const current = store.getSnapshot();
            if (current[source]) throw new Error('O emblema deste Wrapped já foi resgatado.');
            const key = PERSONA_KEYS.find((persona) => persona === body.badge);
            if (!key) throw new Error('Emblema indisponível para resgate.');
            const badge: OwnedBadge = { ...badgeFor(key), claimedAt: new Date().toISOString() };
            store.set({ ...current, [source]: badge });
            return Promise.resolve(badge);
        },
        onSuccess: (badge, { body }) => {
            onClaimed?.(badge);
            void queryClient.invalidateQueries({ queryKey: ['wrapped', body.registration] });
        }
    });
}
