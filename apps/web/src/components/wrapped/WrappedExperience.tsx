import { useEffect, useState } from 'react';

import type { WrappedProgress } from '#/lib/wrapped/model';

import { WRAPPED_TRANSITION_MS, useCardTransition } from '#/components/wrapped/card-transition';
import { WrappedLoading } from '#/components/wrapped/WrappedLoading';
import { WrappedMotion } from '#/components/wrapped/WrappedMotion';
import { type Story, WrappedPlayer } from '#/components/wrapped/WrappedPlayer';

export function WrappedExperience(props: Parameters<typeof WrappedExperienceContent>[0]) {
    return (
        <WrappedMotion>
            <WrappedExperienceContent {...props} />
        </WrappedMotion>
    );
}

function WrappedExperienceContent({
    year,
    progress,
    stories
}: {
    year: number;
    progress: WrappedProgress | null;
    stories: Story[] | null;
}) {
    const [readyOnOpen] = useState(stories != null);
    const [loadingExited, setLoadingExited] = useState(readyOnOpen);
    const [waited, setWaited] = useState(readyOnOpen);
    const transition = useCardTransition('open');

    useEffect(() => {
        if (waited || !transition) return undefined;
        const timer = setTimeout(() => setWaited(true), WRAPPED_TRANSITION_MS);
        return () => clearTimeout(timer);
    }, [transition, waited]);

    if (stories && (!transition || loadingExited)) {
        return (
            <WrappedPlayer
                stories={stories}
                startDelay={readyOnOpen && transition ? WRAPPED_TRANSITION_MS : 0}
            />
        );
    }

    return (
        <WrappedLoading
            year={year}
            progress={progress}
            ready={stories != null}
            finishing={stories != null && waited}
            onFinished={() => setLoadingExited(true)}
        />
    );
}
