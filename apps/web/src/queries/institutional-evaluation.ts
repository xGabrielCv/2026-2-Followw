import { api } from '#/queries/api';

export const institutionalEvaluationQueryOptions = api.queryOptions(
    'get',
    '/me/institutional-evaluation',
    {},
    { retry: false, staleTime: 6 * 60 * 60_000 }
);
