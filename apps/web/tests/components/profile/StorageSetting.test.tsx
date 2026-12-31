import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { useLayoutEffect } from 'react';

import { useDom } from '../../helpers/dom';

const dom = useDom();
let StorageSetting: typeof import('#/components/profile/StorageSetting').StorageSetting;
let restoreLayoutEffect: () => Promise<void>;

beforeAll(async () => {
    const { useIsoLayoutEffect } = await import('@base-ui/utils/useIsoLayoutEffect');
    await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({
        useIsoLayoutEffect: useLayoutEffect
    }));
    restoreLayoutEffect = async () => {
        await mock.module('@base-ui/utils/useIsoLayoutEffect', () => ({ useIsoLayoutEffect }));
    };
    ({ StorageSetting } = await import('#/components/profile/StorageSetting'));
});
afterAll(() => restoreLayoutEffect?.());
afterEach(() => dom.testing.cleanup());

test('a limpeza diz o que volta ao entrar e o que some de vez, e o prazo conta da última alteração', async () => {
    const page = dom.testing.render(
        <QueryClientProvider client={new QueryClient()}>
            <StorageSetting />
        </QueryClientProvider>
    );
    const { fireEvent, waitFor } = dom.testing;
    fireEvent.click(page.getByRole('button', { name: /Configurar armazenamento/ }));
    await waitFor(() => page.getByRole('dialog'));
    const text = () => page.getByRole('dialog').textContent ?? '';

    expect(text()).toContain('conta da última vez que cada informação foi salva ou alterada');
    expect(text()).not.toContain('Ao reduzir o prazo');
    fireEvent.change(page.getByLabelText('Guardar por'), { target: { value: '7' } });
    expect(text()).toContain('o que não mudou nos últimos 7 dias é apagado');

    fireEvent.click(page.getByRole('button', { name: /^Apagar turmas/ }));
    const confirm = page.getByRole('alertdialog', { name: 'Confirmar limpeza' }).textContent ?? '';
    expect(confirm).toContain('voltam quando você entrar de novo');
    for (const lost of ['Calendário', 'grades', 'todas as contas', 'sem volta', 'backup'])
        expect(confirm).toContain(lost);
});
