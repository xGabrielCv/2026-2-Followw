import { useQuery } from '@tanstack/react-query';

import { useWrappedSummary, type WrappedPeriod } from '#/lib/wrapped/model';
import { meQueryOptions } from '#/queries/me';

/** Prepara a retrospectiva em segundo plano, para o cartão abrir sem espera. */
export function WrappedPreload({ period }: { period?: WrappedPeriod }) {
    const { data: user } = useQuery(meQueryOptions);
    useWrappedSummary(user, period);
    return null;
}
