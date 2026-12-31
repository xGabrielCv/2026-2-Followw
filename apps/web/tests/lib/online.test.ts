import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, test } from 'bun:test';

import { watchConnection } from '#/lib/online';

import { useDom } from '../helpers/dom';

useDom();

let onLine = true;
const connection = (value: boolean) => {
    onLine = value;
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => onLine });
};

afterEach(() => {
    connection(true);
    onlineManager.setOnline(true);
});

test('ao retomar o app, sai do modo sem conexão mesmo sem o aviso de rede do sistema', () => {
    connection(false);
    const stop = watchConnection();
    expect(onlineManager.isOnline()).toBe(false);

    connection(true);
    expect(onlineManager.isOnline()).toBe(false);
    document.dispatchEvent(new window.Event('visibilitychange'));
    expect(onlineManager.isOnline()).toBe(true);

    stop();
    connection(false);
    window.dispatchEvent(new window.Event('pageshow'));
    expect(onlineManager.isOnline()).toBe(true);
});
