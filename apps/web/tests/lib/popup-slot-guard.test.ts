import { expect, setSystemTime, test } from 'bun:test';

import { popupSlot } from '#/lib/popup-slot';

test('quem fica atrás de um pop-up ignora o toque enquanto ele está aberto e logo depois de fechar', async () => {
    setSystemTime();
    popupSlot.set('share', true);
    expect(popupSlot.recentlyBusy(50)).toBe(true);
    popupSlot.set('share', false);
    // acabou de fechar: o toque que sobrou do clique no pop-up não pode cair no cartão de trás
    expect(popupSlot.recentlyBusy(50)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(popupSlot.recentlyBusy(50)).toBe(false);
});
