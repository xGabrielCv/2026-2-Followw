import { expect, test } from 'bun:test';

import { keepEarlyScroll } from '#/lib/early-scroll';

import { useDom } from '../helpers/dom';

useDom();

const scrolledTo = (scrollY: number) =>
    Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true });

test('quem já rolou a página enquanto ela abria não volta ao topo', () => {
    let warned = 0;
    document.addEventListener('scroll', () => (warned += 1), { once: true });
    const restore = keepEarlyScroll();
    scrolledTo(400);
    expect(restore()).toBe(false);
    // o roteador precisa saber da posição para devolvê-la ao voltar
    expect(warned).toBe(1);
    // na troca de tela seguinte, ele posiciona normalmente
    expect(restore()).toBe(true);
});

test('quem não rolou segue o caminho normal, na abertura e depois', () => {
    const restore = keepEarlyScroll();
    scrolledTo(0);
    expect(restore()).toBe(true);
    scrolledTo(400);
    expect(restore()).toBe(true);
});
