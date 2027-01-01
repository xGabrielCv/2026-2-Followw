import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { startTransition, useCallback, useMemo, useState } from 'react';

import type { UserProfile } from '#/queries/me';

import { ErrorState } from '#/components/ErrorState';
import { buildStories } from '#/components/wrapped/stories';
import { WrappedAuditPanel } from '#/components/wrapped/WrappedAuditPanel';
import { WrappedExperience } from '#/components/wrapped/WrappedExperience';
import { WrappedError } from '#/components/wrapped/WrappedLoading';
import { accountOption } from '#/lib/account-menu';
import { filterComparisons } from '#/lib/wrapped/compare';
import {
    configuredPeriod,
    defaultWrappedPeriod,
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
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/wrapped')({
    ssr: false,
    validateSearch: (
        search: Record<string, unknown>
    ): { periodo?: string; conferencia?: true } => ({
        ...(typeof search.periodo === 'string' && periodFromKey(search.periodo)
            ? { periodo: search.periodo }
            : {}),
        ...(search.conferencia === true ||
        search.conferencia === 'true' ||
        search.conferencia === '1'
            ? { conferencia: true as const }
            : {})
    }),
    head: () => ({ meta: [{ title: 'Seu período na UnB | Followw' }] }),
    errorComponent: ErrorState,
    component: WrappedPage
});

function WrappedPage() {
    const profile = useQuery(meQueryOptions);
    const user = profile.data;
    const { periodo } = Route.useSearch();
    const inWindow = useWrappedOpen();
    const { config, wrapped, wrappedPeriod } = useAppConfig();
    if (profile.isPending) return null;
    if (profile.isError && !user) return <WrappedError />;
    if (!user) return <Navigate to="/login" replace />;
    if (!config) return null;
    // o atual só abre com cartão ativo e dentro da janela; os anteriores, pela Conta
    const account = accountOption(config, 'wrapped');
    const isCurrent = !periodo || periodo === configuredPeriod(wrappedPeriod).key;
    const requested = periodFromKey(periodo);
    const calendarYear = defaultWrappedPeriod().year;
    const allowed = isCurrent
        ? inWindow
        : wrapped &&
          (account?.when === 'always' || (account && inWindow)) &&
          requested !== null &&
          requested.year < calendarYear;
    if (!allowed) return <Navigate to="/" replace />;
    return <WrappedContent user={user} />;
}

function WrappedContent({ user }: { user: UserProfile }) {
    const { periodo, conferencia } = Route.useSearch();
    const {
        wrappedPeriod,
        wrappedClassmates,
        wrappedExtras,
        wrappedComparePace,
        wrappedCompareApproval,
        wrappedCompareClassrooms,
        wrappedAudit
    } = useAppConfig();
    const period = useMemo(
        () => periodFromKey(periodo) ?? configuredPeriod(wrappedPeriod),
        [wrappedPeriod, periodo]
    );
    const loaded = useWrapped(user, period);
    const state = useMemo(
        () =>
            withComparisons(wrappedClassmates ? loaded : withoutClassmates(loaded), {
                pace: wrappedComparePace,
                approval: wrappedCompareApproval,
                classrooms: wrappedCompareClassrooms
            }),
        [
            loaded,
            wrappedClassmates,
            wrappedComparePace,
            wrappedCompareApproval,
            wrappedCompareClassrooms
        ]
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
    const wrapped = state.status === 'success' ? state.wrapped : null;
    const stories = useMemo(
        () =>
            wrapped
                ? buildStories(wrapped, {
                      selected,
                      onSelect: selectPersona,
                      yearClassrooms,
                      claimedBadge,
                      onBadgeClaimed: setClaimedBadge,
                      extraCards: wrappedExtras
                  })
                : null,
        [claimedBadge, selectPersona, selected, wrapped, wrappedExtras, yearClassrooms]
    );

    if (state.status === 'error') return <WrappedError />;
    if (conferencia && wrappedAudit && wrapped)
        return <WrappedAuditPanel wrapped={wrapped} back={period.key} />;
    return (
        <WrappedExperience
            year={period.year}
            progress={state.status === 'loading' ? state.progress : null}
            stories={stories}
        />
    );
}

/** Comparativos desligados no painel somem do resultado, sem recalcular nada. */
function withComparisons(
    state: ReturnType<typeof useWrapped>,
    allowed: { pace: boolean; approval: boolean; classrooms: boolean }
): ReturnType<typeof useWrapped> {
    if (state.status !== 'success' || (allowed.pace && allowed.approval && allowed.classrooms))
        return state;
    return {
        status: 'success',
        wrapped: {
            ...state.wrapped,
            comparisons: filterComparisons(state.wrapped.comparisons, allowed)
        }
    };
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
