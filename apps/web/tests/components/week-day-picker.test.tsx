import { expect, test } from 'bun:test';

import { WeekDayPicker } from '#/components/WeekDayPicker';

import { useDom } from '../helpers/dom';

const dom = useDom();

test('o leitor de tela ouve o dia por extenso, começando pelo que está escrito no botão', () => {
    const chosen: string[] = [];
    const page = dom.testing.render(
        <WeekDayPicker
            days={[{ date: '2026-12-28', weekday: 1 }]}
            selectedDate="2026-12-28"
            onSelect={({ date }) => chosen.push(date)}
        />
    );
    page.getByRole('button', { name: 'SEG 28: segunda-feira, 28 de dezembro' }).click();
    expect(chosen).toEqual(['2026-12-28']);
});
