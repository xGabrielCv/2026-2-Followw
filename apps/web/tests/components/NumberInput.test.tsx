import { afterEach, expect, test } from 'bun:test';
import { useState } from 'react';

import { NumberInput } from '#/components/NumberInput';

import { useDom } from '../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

function field(start: number | null = 480) {
    const values: (number | null)[] = [];
    function Form() {
        const [value, setValue] = useState(start);
        return (
            <NumberInput
                aria-label="Horas"
                min={30}
                max={480}
                empty={null}
                value={value}
                onValue={(next) => {
                    values.push(next);
                    setValue(next);
                }}
            />
        );
    }
    const input = dom.testing
        .render(<Form />)
        .getByLabelText('Horas') as unknown as HTMLInputElement;
    // uma tecla de cada vez, como numa digitação de verdade
    const type = (text: string) => {
        for (let size = 1; size <= text.length; size++) {
            dom.testing.fireEvent.change(input, { target: { value: text.slice(0, size) } });
            expect(input.value).toBe(text.slice(0, size));
        }
    };
    return { input, type, values, leave: () => dom.testing.fireEvent.blur(input) };
}

test('dá para digitar um número que começa abaixo do mínimo', () => {
    const { input, type, values, leave } = field();
    type('120');
    expect(values).toEqual([120]);
    leave();
    expect(input.value).toBe('120');
});

test('ao sair, o que passou dos limites vai para o mais próximo', () => {
    const { input, type, values, leave } = field();
    type('900');
    expect(values).toEqual([90]);
    leave();
    expect([input.value, values.at(-1)]).toEqual(['480', 480]);
    type('7');
    leave();
    expect([input.value, values.at(-1)]).toEqual(['30', 30]);
});

test('vazio é um valor, e o zero à esquerda some ao sair', () => {
    const { input, type, values, leave } = field();
    dom.testing.fireEvent.change(input, { target: { value: '' } });
    leave();
    expect([input.value, values.at(-1)]).toEqual(['', null]);
    type('0150');
    leave();
    expect([input.value, values.at(-1)]).toEqual(['150', 150]);
});
