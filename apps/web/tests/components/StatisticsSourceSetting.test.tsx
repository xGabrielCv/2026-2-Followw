import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test } from 'bun:test';

import {
    STATISTICS_SOURCE_DESCRIPTIONS,
    readStatisticsSource,
    saveStatisticsSource
} from '#/lib/statistics-source';

import { useBaseUi } from '../helpers/base-ui';
import { useDom } from '../helpers/dom';

const dom = useDom();
useBaseUi();

afterEach(() => {
    saveStatisticsSource('average');
    dom.testing.cleanup();
});

test('mostra a fonte em uso com a explicação dela e acompanha a troca', async () => {
    const { StatisticsSourceSetting } =
        await import('#/components/profile/StatisticsSourceSetting');
    const page = dom.testing.render(
        <QueryClientProvider client={new QueryClient()}>
            <StatisticsSourceSetting />
        </QueryClientProvider>
    );
    const field = page.getByRole('combobox', { name: 'Fonte das estatísticas públicas' });
    expect(field.textContent).toContain('Média combinada');
    expect(page.container.textContent).toContain(STATISTICS_SOURCE_DESCRIPTIONS.average);

    dom.testing.act(() => saveStatisticsSource('tamburetei'));
    expect(readStatisticsSource()).toBe('tamburetei');
    await dom.testing.waitFor(() => expect(field.textContent).toContain('Só Tamburetei'));
    expect(page.container.textContent).toContain(STATISTICS_SOURCE_DESCRIPTIONS.tamburetei);
});
