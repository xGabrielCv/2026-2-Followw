import { api } from '#/queries/api';

// Grafo público e igual para todos: o cruzamento com o histórico é feito no aparelho.
export const equivalencesQueryOptions = api.queryOptions(
    'get',
    '/public/subjects/equivalences',
    {},
    { staleTime: 60 * 60_000 }
);
