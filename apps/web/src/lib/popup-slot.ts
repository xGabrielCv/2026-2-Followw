/** Só um pop-up por vez: cada aviso diz aqui quando quer abrir e quando está aberto; a prioridade decide quem vai primeiro. */
export const POPUP_IDS = ['whatsnew', 'alert', 'share', 'event', 'reminder'] as const;
export type PopupId = (typeof POPUP_IDS)[number];

const DEFAULT_ORDER: readonly string[] = POPUP_IDS;
const open = new Set<string>();
const wanting = new Set<string>();
let order: readonly string[] = DEFAULT_ORDER;
const listeners = new Set<() => void>();
let snapshot = '';
// janela aberta pela tela ou pela própria pessoa: passa na frente de qualquer aviso automático
const WINDOW = 'window';
let windows = 0;
// quando um pop-up abriu ou fechou por último: um toque ainda a caminho não pode cair no que está atrás
let lastChange = 0;

const publish = () => {
    lastChange = Date.now();
    snapshot = `${[...open].toSorted().join(',')}|${[...wanting].toSorted().join(',')}|${order.join(',')}`;
    for (const listener of listeners) listener();
};

const split = (text: string) => (text ? text.split(',') : []);
const parse = (state: string) => {
    const [opened = '', wants = '', ranking = ''] = state.split('|');
    return { opened: split(opened), wants: split(wants), ranking: split(ranking) };
};

export const popupSlot = {
    /** Uma janela que não é aviso automático está na tela; devolve quem a libera. */
    hold: () => {
        windows += 1;
        popupSlot.set(WINDOW, true);
        return () => {
            windows -= 1;
            if (!windows) popupSlot.set(WINDOW, false);
        };
    },
    /** O pop-up está aberto na tela. */
    set: (id: string, value: boolean) => {
        if (open.has(id) === value) return;
        if (value) open.add(id);
        else open.delete(id);
        publish();
    },
    /** O pop-up quer abrir (tem o que mostrar), mesmo que ainda espere a vez. */
    want: (id: string, value: boolean) => {
        if (wanting.has(id) === value) return;
        if (value) wanting.add(id);
        else wanting.delete(id);
        publish();
    },
    /** Ordem de prioridade vinda do painel; ids que faltam vão para o fim, na ordem padrão. */
    setOrder: (next: readonly string[] | undefined) => {
        const known = (next ?? []).filter(
            (id, index, all) => DEFAULT_ORDER.includes(id) && all.indexOf(id) === index
        );
        const merged = [...known, ...DEFAULT_ORDER.filter((id) => !known.includes(id))];
        if (merged.join(',') === order.join(',')) return;
        order = merged;
        publish();
    },
    /**
     * Há um pop-up na tela, ou algum abriu ou fechou há menos de `ms`. Quem fica atrás dele (como o
     * cartão do Wrapped) ignora o toque, que é o que sobrou do clique no pop-up.
     */
    recentlyBusy: (ms = 600) => open.size > 0 || Date.now() - lastChange < ms,
    getSnapshot: () => snapshot,
    getServerSnapshot: () => '',
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }
};
snapshot = `||${order.join(',')}`;

/** Algum dos pop-ups `ids` está aberto neste momento. */
export const busyWith = (state: string, ...ids: string[]) => {
    const { opened } = parse(state);
    return ids.some((id) => opened.includes(id));
};

/**
 * `id` precisa esperar: há uma janela na tela, outro aviso aberto ou um de prioridade maior que quer
 * abrir. Um aviso já aberto só sai da frente para uma janela, e volta quando ela fecha.
 */
export const blocked = (state: string, id: string) => {
    const { opened, wants, ranking } = parse(state);
    if (opened.includes(WINDOW)) return true;
    if (opened.includes(id)) return false;
    if (opened.length > 0) return true;
    const rank = (value: string) => {
        const index = (ranking.length ? ranking : [...DEFAULT_ORDER]).indexOf(value);
        return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    return wants.some((other) => other !== id && rank(other) < rank(id));
};
