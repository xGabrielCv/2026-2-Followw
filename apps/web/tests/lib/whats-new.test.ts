import { expect, test } from 'bun:test';

import { shouldAutoShow, whatsNewOpen, whatsNewRequest } from '#/lib/whats-new';

const notice = (display: 'off' | 'normal' | 'forced', key = 'k1') => ({ display, key });

test('desligado nunca abre sozinho', () => {
    expect(shouldAutoShow(notice('off'), undefined)).toBe(false);
    expect(shouldAutoShow(null, undefined)).toBe(false);
});

test('ligado abre até a pessoa escolher não ver mais, e volta com texto novo', () => {
    expect(shouldAutoShow(notice('normal'), undefined)).toBe(true);
    expect(shouldAutoShow(notice('normal'), 'k1')).toBe(false);
    expect(shouldAutoShow(notice('normal', 'k2'), 'k1')).toBe(true);
});

test('forçado abre em toda abertura, mesmo já dispensado', () => {
    expect(shouldAutoShow(notice('forced'), 'k1')).toBe(true);
});

test('o pedido manual avisa quem escuta e o estado aberto é observável', () => {
    const calls: string[] = [];
    const stop = whatsNewRequest.subscribe(() => calls.push('pedido'));
    const before = whatsNewRequest.getSnapshot();
    whatsNewRequest.request();
    stop();
    expect(calls).toEqual(['pedido']);
    expect(whatsNewRequest.getSnapshot()).toBe(before + 1);
    whatsNewOpen.set(true);
    expect(whatsNewOpen.getSnapshot()).toBe(true);
    whatsNewOpen.set(false);
});
