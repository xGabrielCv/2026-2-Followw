import { expect, test } from 'bun:test';
import { type ComponentType, Suspense } from 'react';

import { late, MissingPart, Nothing } from '#/components/late';

import { useDom } from '../helpers/dom';

const dom = useDom();
type Named = { name: string };
const Hello = ({ name }: Named) => <p>Oi, {name}</p>;

async function show(load: () => Promise<ComponentType<Named>>, Missing: ComponentType<Named>) {
    const Part = late(load, Missing);
    const page = dom.testing.render(
        <main>
            <h1>A página</h1>
            <Suspense fallback={<p>Carregando</p>}>
                <Part name="Ana" />
            </Suspense>
        </main>
    );
    await dom.testing.act(async () => {
        await Bun.sleep(5);
    });
    expect(page.getByText('A página')).toBeTruthy();
    return page;
}

test('o arquivo que baixou aparece, com os dados da página', async () => {
    const page = await show(async () => Hello, MissingPart);
    expect(page.queryByText('Carregando')).toBeNull();
    expect(page.getByText('Oi, Ana')).toBeTruthy();
});

test('o arquivo que não baixou dá lugar ao aviso, sem derrubar a página', async () => {
    const page = await show(() => Promise.reject(new TypeError('Failed to fetch')), MissingPart);
    expect(page.getByText(/não terminou de baixar/)).toBeTruthy();
    expect(page.getByRole('button', { name: 'Recarregar' })).toBeTruthy();
});

test('um enfeite que não baixou só não aparece', async () => {
    const page = await show(() => Promise.reject(new TypeError('Failed to fetch')), Nothing);
    expect(page.getByRole('main').textContent).toBe('A página');
});

test('com a recarga a caminho, continua carregando em vez de piscar um erro', async () => {
    // é o que o Vite entrega quando a recarga automática assumiu a falha
    const handled = undefined as unknown as ComponentType<Named>;
    const page = await show(async () => handled, MissingPart);
    expect(page.getByText('Carregando')).toBeTruthy();
});
