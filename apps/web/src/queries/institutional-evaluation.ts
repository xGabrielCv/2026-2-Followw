import { api } from '#/queries/api';

export const institutionalEvaluationQueryOptions = api.queryOptions(
    'get',
    '/me/institutional-evaluation',
    {},
    { retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: true }
);
