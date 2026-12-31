import { useQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import { useMemo } from 'react';

import { useCalendarEntries } from '#/queries/events';
import { latestNewsQueryOptions } from '#/queries/posts';

/**
 * O que o aluno lançou junto das provas e entregas que os professores publicaram no SIGAA, em ordem.
 * Os prazos saem das mesmas postagens das notícias: juntar não faz pedido a mais.
 */
export function useAgendaEntries(hasClassrooms: boolean) {
    const personal = useCalendarEntries().data;
    // o cache salvo pode voltar antes de a página hidratar, e o servidor nunca traz os prazos
    const enabled = useHydrated() && hasClassrooms;
    const feed = useQuery({ ...latestNewsQueryOptions, enabled });
    const deadlines = enabled ? feed.data?.deadlines : undefined;
    const entries = useMemo(
        () =>
            [...personal, ...(deadlines ?? [])].toSorted(
                (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')
            ),
        [personal, deadlines]
    );
    return { entries, outdated: enabled && (feed.isError || Boolean(feed.data?.partial)) };
}
