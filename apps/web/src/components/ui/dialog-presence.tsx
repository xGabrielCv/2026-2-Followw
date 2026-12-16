import { useEffect } from 'react';

import { popupSlot } from '#/lib/popup-slot';

/** Vai dentro do conteúdo de toda janela: enquanto ela existe, os avisos automáticos esperam. */
export function DialogPresence() {
    useEffect(() => popupSlot.hold(), []);
    return null;
}
