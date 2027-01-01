import { afterAll, beforeAll, mock } from 'bun:test';
import { useLayoutEffect } from 'react';

const MODULE = '@base-ui/utils/useIsoLayoutEffect';

/**
 * Janelas e listas da base-ui decidem, ao serem importadas, se há navegador; no teste ainda não há.
 * Vale antes de `useDom`, e os componentes precisam ser importados dentro do teste.
 */
export function useBaseUi() {
    let original: typeof useLayoutEffect;
    beforeAll(async () => {
        ({ useIsoLayoutEffect: original } = await import('@base-ui/utils/useIsoLayoutEffect'));
        await mock.module(MODULE, () => ({ useIsoLayoutEffect: useLayoutEffect }));
    });
    afterAll(() => mock.module(MODULE, () => ({ useIsoLayoutEffect: original })));
}
