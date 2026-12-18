import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate, redirect } from '@tanstack/react-router';
import { startTransition, useCallback, useMemo, useState } from 'react';

import type { UserProfile } from '#/queries/me';

import { ErrorState } from '#/components/ErrorState';
import { buildStories } from '#/components/wrapped/stories';
import { WrappedExperience } from '#/components/wrapped/WrappedExperience';
import { WrappedError } from '#/components/wrapped/WrappedLoading';
import {
    configuredPeriod,
    countsInWrapped,
    type OwnedBadge,
    periodFromKey,
    previewPersona,
    type PersonaKey,
    useWrapped
} from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/wrapped')({
    validateSearch: (search: Record<string, unknown>): { periodo?: string } =>
        typeof search.periodo === 'string' && periodFromKey(search.periodo)
            ? { periodo: search.periodo }
            : {},
    loader: async ({ context: { queryClient } }) => {
        const user = await loadQuery(queryClient, meQueryOptions);
        if (!user) throw redirect({ to: '/login' });
    },
    head: () => ({ meta: [{ title: 'Seu período na UnB | Followw' }] }),
    errorComponent: ErrorState,
    component: WrappedPage
});

function WrappedPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { periodo } = Route.useSearch();
    const inWindow = useWrappedOpen();
    if (!user) return null;
    // fora da janela do painel, só os períodos anteriores (pedidos por Conta) continuam abertos
    if (!periodo && !inWindow) return <Navigate to="/" replace />;
    return <WrappedContent user={user} />;
}

function WrappedContent({ user }: { user: UserProfile }) {
    const { periodo } = Route.useSearch();
    const { wrappedPeriod, wrappedClassmates, wrappedExtras } = useAppConfig();
    const period = useMemo(
        () => periodFromKey(periodo) ?? configuredPeriod(wrappedPeriod),
        [wrappedPeriod, periodo]
    );
    const loaded = useWrapped(user, period);
    const state = useMemo(
        () => (wrappedClassmates ? loaded : withoutClassmates(loaded)),
        [loaded, wrappedClassmates]
    );
    const { data: allClassrooms } = useQuery(allClassroomsQueryOptions);
    const [selected, setSelected] = useState<PersonaKey>();
    const [claimedBadge, setClaimedBadge] = useState<OwnedBadge>();
    const yearClassrooms = useMemo(
        () =>
            allClassrooms?.filter(
                (classroom) =>
                    period.semesters.includes(classroom.semester) && countsInWrapped(classroom)
            ),
        [allClassrooms, period]
    );
    const selectPersona = useCallback(
        (key: PersonaKey) => startTransition(() => setSelected(key)),
        []
    );
    const stories = useMemo(
        () =>
            state.status === 'success'
                ? buildStories(state.wrapped, {
                      selected,
                      onSelect: selectPersona,
                      yearClassrooms,
                      claimedBadge,
                      onBadgeClaimed: setClaimedBadge,
                      extraCards: wrappedExtras
                  })
                : null,
        [claimedBadge, selectPersona, selected, state, wrappedExtras, yearClassrooms]
    );

    if (state.status === 'error') return <WrappedError />;
    return (
        <WrappedExperience
            year={period.year}
            progress={state.status === 'loading' ? state.progress : null}
            stories={stories}
        />
    );
}

/** Com as cartas de colegas desligadas no painel, os colegas e a personalidade deles somem. */
function withoutClassmates(state: ReturnType<typeof useWrapped>): ReturnType<typeof useWrapped> {
    if (state.status !== 'success') return state;
    const { wrapped } = state;
    const unlocked = wrapped.unlockedPersonas.filter((persona) => persona.key !== 'social');
    return {
        status: 'success',
        wrapped: {
            ...wrapped,
            classmates: null,
            unlockedPersonas: unlocked.length ? unlocked : [previewPersona('constante')],
            persona: unlocked[0] ?? previewPersona('constante'),
            badges: wrapped.badges.filter((badge) => badge.key !== 'social')
        }
    };
}
