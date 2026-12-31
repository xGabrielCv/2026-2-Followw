import { expect, test } from 'bun:test';

import { afterShowing } from '#/lib/seen-news';

test('na primeira vez, as notícias que já existem não viram novidade', () => {
    expect(afterShowing([], ['a', 'b'], 'a')).toEqual(['a', 'b']);
});

test('só a notícia que passou na tela conta como vista', () => {
    const seen = ['a', 'b'];
    const next = afterShowing(seen, ['c', 'd', 'a'], 'c');
    expect(next).toEqual(['a', 'c']);
    expect(next).not.toContain('d');
    // sem mudança, a mesma lista: nada é regravado
    expect(afterShowing(next, ['c', 'd', 'a'], 'c')).toBe(next);
});
