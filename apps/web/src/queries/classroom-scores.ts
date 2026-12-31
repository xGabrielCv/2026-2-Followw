import { useSuspenseQuery } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';

import { type ScoreItem, scoresStore, setScores } from '#/lib/classroom-scores';
import { meQueryOptions } from '#/queries/me';

const NONE: ScoreItem[] = [];
const noSubscribe = () => () => {};
const noScores = () => NONE;

/** As avaliações e notas que o aluno anotou para a turma, só neste navegador. */
export function useClassroomScores(id: string) {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const store = user ? scoresStore(user.registration) : null;
    const items = useSyncExternalStore(
        store?.subscribe ?? noSubscribe,
        store ? () => store.getSnapshot()[id] ?? NONE : noScores,
        noScores
    );
    const save = useCallback(
        (next: ScoreItem[]) => {
            if (store) store.set(setScores(store.getSnapshot(), id, next));
        },
        [store, id]
    );
    return { items, save };
}
