import { expect, test } from 'bun:test';

import { blocked, popupSlot } from '#/lib/popup-slot';

test('uma janela na tela faz todo aviso automático esperar, mesmo o que já estava aberto', () => {
    popupSlot.set('reminder', true);
    expect(blocked(popupSlot.getSnapshot(), 'reminder')).toBe(false);
    const first = popupSlot.hold();
    const second = popupSlot.hold();
    expect(blocked(popupSlot.getSnapshot(), 'reminder')).toBe(true);
    expect(blocked(popupSlot.getSnapshot(), 'whatsnew')).toBe(true);
    first();
    expect(blocked(popupSlot.getSnapshot(), 'whatsnew')).toBe(true);
    second();
    popupSlot.set('reminder', false);
    expect(blocked(popupSlot.getSnapshot(), 'whatsnew')).toBe(false);
});
