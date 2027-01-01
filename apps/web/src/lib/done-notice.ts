/** O que dizer depois que um envio, uma edição ou uma exclusão da comunidade deu certo. */
export interface DoneNotice {
    title: string;
    description?: string;
}

// `*` vale por um pedaço qualquer do caminho. As telas que já confirmam sozinhas ficam de fora.
const MESSAGES: Record<string, DoneNotice | undefined> = {
    'POST reviews': { title: 'Avaliação publicada' },
    'PUT reviews/*': { title: 'Avaliação atualizada' },
    'DELETE reviews/*': { title: 'Avaliação apagada' },
    'POST forum': { title: 'Publicado na Comunidade' },
    'DELETE forum/*': { title: 'Publicação apagada' },
    'POST forum/*/replies': { title: 'Resposta publicada' },
    'DELETE forum/*/replies/*': { title: 'Resposta apagada' },
    'POST materials/*': { title: 'Material publicado' },
    'PATCH materials/*/*': { title: 'Material atualizado' },
    'DELETE materials/*/*': { title: 'Material apagado' },
    'POST materials/*/requests': { title: 'Pedido publicado' },
    'DELETE materials/*/requests/*': { title: 'Pedido retirado da lista' },
    'PUT groups/*/*/*': { title: 'Grupos salvos' },
    'POST tutorials': { title: 'Guia publicado' },
    'POST lost-items': {
        title: 'Aviso publicado',
        description: 'Para encerrar ou apagar, use este navegador.'
    }
};

// palavras fixas do caminho; todo o resto é identificador
const FIXED = new Set(['replies', 'requests', 'resolved']);

/** `parts` é o caminho do pedido, ex.: `['forum', id, 'replies']`. */
export function doneNotice(method: string, parts: readonly string[]): DoneNotice | undefined {
    // com foto, o aviso vai por outro endereço, mas é o mesmo envio
    const path = parts.join('/') === 'lost-items/photos' ? ['lost-items'] : parts;
    const shape = path.map((part, index) => (index === 0 || FIXED.has(part) ? part : '*'));
    return MESSAGES[`${method} ${shape.join('/')}`];
}

const listeners = new Set<(notice: DoneNotice) => void>();

/** Só quando o conteúdo valeu na hora: o que foi para análise tem aviso próprio (`held-submission`). */
export function announceDone(method: string, parts: readonly string[]) {
    const notice = doneNotice(method, parts);
    if (notice) listeners.forEach((listener) => listener(notice));
}

export function onDone(listener: (notice: DoneNotice) => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
