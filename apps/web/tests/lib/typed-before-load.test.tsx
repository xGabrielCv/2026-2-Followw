import { expect, test } from 'bun:test';
import { useState } from 'react';
import { flushSync } from 'react-dom';

import { Input } from '#/components/ui/input';

import { useDom } from '../helpers/dom';

const dom = useDom();

function input(element: HTMLElement) {
    if (!(element instanceof HTMLInputElement)) throw new Error('não é um campo de texto');
    return element;
}

/** Escreve como o preenchimento automático: o valor todo de uma vez, sem passar pelo React. */
function autofill(field: HTMLInputElement, text: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
}

test('o que o navegador preenche não some se a tela for redesenhada no meio do aviso', async () => {
    const { act, render } = dom.testing;
    let redraw = () => {};
    function Form() {
        const [text, setText] = useState('');
        const [, setCount] = useState(0);
        redraw = () => setCount((count) => count + 1);
        return (
            <>
                <Input
                    aria-label="Matrícula"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                />
                <output>{text}</output>
            </>
        );
    }
    const page = render(<Form />);
    const field = input(page.getByRole('textbox', { name: 'Matrícula' }));
    // o React ouve o aviso em duas etapas (na ida e na volta); aqui a tela é redesenhada entre elas
    const between = () => flushSync(redraw);
    document.addEventListener('input', between, true);
    try {
        await act(async () => autofill(field, '251000000'));
    } finally {
        document.removeEventListener('input', between, true);
    }
    expect(field.value).toBe('251000000');
    expect(page.getByRole('status').textContent).toBe('251000000');
});

test('apagar o campo também vale, mesmo com a tela redesenhada no meio do aviso', async () => {
    const { act, render } = dom.testing;
    let redraw = () => {};
    function Form() {
        const [text, setText] = useState('251000000');
        const [, setCount] = useState(0);
        redraw = () => setCount((count) => count + 1);
        return (
            <Input
                aria-label="Matrícula"
                value={text}
                onChange={(event) => setText(event.target.value)}
            />
        );
    }
    const page = render(<Form />);
    const field = input(page.getByRole('textbox', { name: 'Matrícula' }));
    let redraws = 0;
    const between = () => {
        redraws++;
        flushSync(redraw);
    };
    document.addEventListener('input', between, true);
    try {
        await act(async () => autofill(field, ''));
    } finally {
        document.removeEventListener('input', between, true);
    }
    expect(redraws).toBe(1);
    expect(field.value).toBe('');
});
