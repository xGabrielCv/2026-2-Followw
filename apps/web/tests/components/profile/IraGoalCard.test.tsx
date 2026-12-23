import { afterEach, expect, test } from 'bun:test';

import { IraGoalCard } from '#/components/profile/IraGoalCard';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

test('sem disciplina nem semestre faltando, não lista o IRA por menção', () => {
    const page = dom.testing.render(
        <IraGoalCard points={600} weight={120} period={2} freeClassrooms={[]} onApply={() => {}} />
    );
    dom.testing.fireEvent.change(page.getByLabelText('IRA desejado'), {
        target: { value: '4,5' }
    });
    expect(page.baseElement.textContent).toContain('Você já está com IRA igual ou acima');
    expect(page.baseElement.textContent).not.toContain('IRA final se tirar a mesma menção');
});
