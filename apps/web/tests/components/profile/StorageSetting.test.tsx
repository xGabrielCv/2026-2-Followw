import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeAll, expect, test } from 'bun:test';

import { useBaseUi } from '../../helpers/base-ui';
import { useDom } from '../../helpers/dom';

const dom = useDom();
useBaseUi();
let StorageSetting: typeof import('#/components/profile/StorageSetting').StorageSetting;

beforeAll(async () => {
    ({ StorageSetting } = await import('#/components/profile/StorageSetting'));
});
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
