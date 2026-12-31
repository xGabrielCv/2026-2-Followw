import { accountStore } from '#/lib/local-storage';

// Quais notícias da Início já passaram na tela, para marcar as novas. Só as que estão na lista atual,
// só neste navegador. Não é a marca "Lida" das postagens, que é o aluno quem põe.
const EMPTY: string[] = [];

export const seenNewsStore = (registration: string) =>
    accountStore<string[]>(`news-seen:${registration}`, EMPTY);

/**
 * O que guardar depois de mostrar uma notícia. Sem nada guardado, é a primeira vez neste aparelho:
 * todas as atuais entram como vistas, para as antigas não aparecerem como novas.
 */
export function afterShowing(seen: string[], current: string[], shown: string): string[] {
    if (seen.length === 0) return current;
    const kept = seen.filter((key) => current.includes(key));
    if (!kept.includes(shown)) return [...kept, shown];
    return kept.length === seen.length ? seen : kept;
}
