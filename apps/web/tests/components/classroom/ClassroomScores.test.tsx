import { afterEach, expect, test } from 'bun:test';
import { useState } from 'react';

import type { ScoreItem } from '#/lib/classroom-scores';

import { ScoresPanel } from '#/components/classroom/ClassroomScoresDialog';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

function render(initial: ScoreItem[] = [], planned: string[] = []) {
    const saved: { items: ScoreItem[] } = { items: initial };
    function Page() {
        const [items, setItems] = useState(initial);
        return (
            <ScoresPanel
                items={items}
                planned={planned}
                onSave={(next) => {
                    saved.items = next;
                    setItems(next);
                }}
            />
        );
    }
    const page = dom.testing.render(<Page />);
    const type = (label: string, value: string) =>
        dom.testing.fireEvent.change(page.getByLabelText(label), { target: { value } });
    return { page, saved, type };
}

test('anota nota com vírgula, calcula e guarda enquanto digita', () => {
    const { page, saved, type } = render();
    type('Nome da avaliação 1', 'P1');
    type('Peso de P1', '6');
    type('Nota de P1', '4,5');
    dom.testing.fireEvent.click(page.getByRole('button', { name: 'Avaliação' }));
    type('Nome da avaliação 2', 'P2');
    type('Peso de P2', '4');
    expect(saved.items.map(({ name, weight, score }) => [name, weight, score])).toEqual([
        ['P1', 6, 4.5],
        ['P2', 4, null]
    ]);
    const result = page.getByRole('region', { name: 'Resultado' }).textContent;
    expect(result).toContain('Média até aqui4,50');
    // (5 × 10 − 27) ÷ 4 = 5,75
    expect(result).toContain('MM5,75');
    expect(result).toContain('SSnão dá mais');
});

test('número errado é apontado e não apaga o que já estava guardado', () => {
    const { page, saved, type } = render([{ id: 'a', name: 'P1', weight: 1, score: 8 }]);
    type('Nota de P1', '12');
    expect(page.getByRole('alert').textContent).toContain('nota de 0 a 10');
    expect(page.getByLabelText('Nota de P1').getAttribute('aria-invalid')).toBe('true');
    expect(page.queryByRole('region', { name: 'Resultado' })).toBeNull();
    expect(saved.items[0]?.score).toBe(8);
    type('Nota de P1', '9');
    expect(saved.items[0]?.score).toBe(9);
    expect(page.getByRole('region', { name: 'Resultado' }).textContent).toContain(
        'Média final9,00 · SS'
    );
});

test('traz os nomes do plano de ensino sem repetir o que já foi digitado', () => {
    const { page, saved } = render(
        [{ id: 'a', name: 'prova 1', weight: 2, score: 7 }],
        ['Prova 1', 'Prova 2']
    );
    dom.testing.fireEvent.click(page.getByRole('button', { name: 'Trazer do plano de ensino' }));
    expect(saved.items.map(({ name }) => name)).toEqual(['prova 1', 'Prova 2']);
    expect(page.queryByRole('button', { name: 'Trazer do plano de ensino' })).toBeNull();
    dom.testing.fireEvent.click(page.getByRole('button', { name: 'Remover prova 1' }));
    expect(saved.items.map(({ name }) => name)).toEqual(['Prova 2']);
});
