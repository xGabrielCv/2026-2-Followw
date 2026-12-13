import { afterEach, expect, test } from 'bun:test';

import { announceBlocked, blockArea, blockedNotice } from './personal-block';

afterEach(() => blockedNotice.set(null));

test('a área vem do caminho do pedido', () => {
    expect(blockArea(['forum'])).toBe('forum');
    expect(blockArea(['forum', 'id', 'replies'])).toBe('reply');
    expect(blockArea(['lost-items'])).toBe('lost-items');
    expect(blockArea(['qualquer'])).toBe('other');
});

test('só a recusa por dado pessoal abre o aviso', () => {
    announceBlocked(['forum'], { detail: 'Entrada inválida.' });
    expect(blockedNotice.snapshot()).toBeNull();
    announceBlocked(['materials'], {
        personal_data: { types: ['cpf'], formats: ['cpf_bare'], shapes: ['###########'] }
    });
    expect(blockedNotice.snapshot()?.area).toBe('materials');
});
