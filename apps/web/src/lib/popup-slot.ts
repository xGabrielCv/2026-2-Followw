/** Só um pop-up por vez: cada aviso diz aqui quando está aberto e os outros esperam. */
const open = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = '';

export const popupSlot = {
    set: (id: string, value: boolean) => {
        if (open.has(id) === value) return;
        if (value) open.add(id);
        else open.delete(id);
        snapshot = [...open].toSorted().join(',');
        for (const listener of listeners) listener();
    },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => '',
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }
};

/** Algum dos pop-ups `ids` está aberto neste momento. */
export const busyWith = (state: string, ...ids: string[]) => {
    const current = state.split(',');
    return ids.some((id) => current.includes(id));
};
