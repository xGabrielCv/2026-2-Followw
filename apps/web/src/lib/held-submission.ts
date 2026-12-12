/** Envios que ficam em análise antes de aparecer: o que mostrar no aviso logo depois de enviar. */
export interface HeldNotice {
    subject: string;
    time: string;
}

const SUBJECTS: Record<string, string> = {
    forum: 'Sua publicação',
    reply: 'Sua resposta',
    reviews: 'Sua avaliação',
    materials: 'Seu material',
    'lost-items': 'Seu aviso',
    groups: 'Sua lista de grupos',
    tutorials: 'Seu guia'
};

let current: HeldNotice | null = null;
const listeners = new Set<() => void>();

function set(notice: HeldNotice | null) {
    current = notice;
    listeners.forEach((listener) => listener());
}

/** `parts` é o caminho do pedido, ex.: `['forum', id, 'replies']`. */
export function announceHeld(parts: readonly string[], time: string) {
    const kind = parts[0] === 'forum' && parts[2] === 'replies' ? 'reply' : parts[0];
    set({ subject: SUBJECTS[kind] ?? 'Seu envio', time });
}

export const clearHeld = () => set(null);
export const heldSnapshot = () => current;
export const heldServerSnapshot = () => null;

export function subscribeHeld(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** A API responde assim (202) quando o envio foi para a fila em vez de publicar. */
export function isHeld(data: unknown): data is { held: true; id: string; review_time: string } {
    return typeof data === 'object' && data !== null && 'held' in data && data.held === true;
}
