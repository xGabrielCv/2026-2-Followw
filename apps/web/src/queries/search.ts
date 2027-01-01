import type { components } from '#/queries/schema.gen';

import { api } from '#/queries/api';

export type SearchResult = components['schemas']['SearchResult'];
export type SearchType = components['schemas']['SearchType'];

/** Para apontar uma matéria qualquer, com turma ou não. */
export const searchQueryOptions = (q: string, type?: SearchType[]) =>
    api.queryOptions('get', '/public/search', { params: { query: { q, type } } });

/** Para a página Buscar, que só mostra matéria com turma: as outras nem precisam descer. */
export const offerSearchQueryOptions = (q: string, type?: SearchType[], semester?: string) =>
    api.queryOptions('get', '/public/search', {
        params: { query: { q, type, offered: true, ...(semester ? { semester } : {}) } }
    });
