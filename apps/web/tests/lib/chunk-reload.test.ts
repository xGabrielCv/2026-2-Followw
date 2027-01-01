import { describe, expect, setSystemTime, test } from 'bun:test';

import { reloadOnPreloadError, untilReload } from '#/lib/chunk-reload';

function setup(stored?: string) {
    const listeners = new Map<string, (event: Event) => void>();
    let reloads = 0;
    const target = {
        addEventListener: (type: string, fn: (event: Event) => void) => listeners.set(type, fn),
        removeEventListener: (type: string) => listeners.delete(type),
        location: { reload: () => (reloads += 1) }
    };
    const data = new Map<string, string>(stored ? [['followw:chunk-reload', stored]] : []);
    const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value)
    };
    const leave = () => listeners.get('beforeunload')?.(new Event('beforeunload'));
    const fire = () => {
        const event = new Event('vite:preloadError', { cancelable: true });
        listeners.get('vite:preloadError')?.(event);
        return event.defaultPrevented;
    };
    return { target, storage, listeners, fire, leave, reloads: () => reloads };
}

describe('recarga por chunk ausente', () => {
    test('recarrega a página ao falhar o carregamento de um chunk', async () => {
        const { target, storage, fire, reloads } = setup();
        reloadOnPreloadError(target, storage);

        expect(fire()).toBe(true);
        await Bun.sleep(5);
        expect(reloads()).toBe(1);
    });

    test('espera o que ainda está sendo gravado no aparelho antes de recarregar', async () => {
        const { target, storage, fire, reloads } = setup();
        const saving = Promise.withResolvers<void>();
        reloadOnPreloadError(target, storage, () => saving.promise);

        expect(fire()).toBe(true);
        await Bun.sleep(5);
        expect(reloads()).toBe(0);
        // outro arquivo que falhe nesse meio tempo não vira tela de erro
        expect(fire()).toBe(true);
        saving.resolve();
        await Bun.sleep(5);
        expect(reloads()).toBe(1);
    });

    test('recarrega mesmo que a gravação falhe', async () => {
        const { target, storage, fire, reloads } = setup();
        reloadOnPreloadError(target, storage, () => Promise.reject(new Error('Disco cheio')));

        fire();
        await Bun.sleep(5);
        expect(reloads()).toBe(1);
    });

    test('não recarrega de novo logo após uma recarga', () => {
        const { target, storage, fire, reloads } = setup(String(Date.now()));
        reloadOnPreloadError(target, storage);

        expect(fire()).toBe(false);
        expect(reloads()).toBe(0);
    });

    test('não recarrega por cima de quem está saindo da página', () => {
        // o Firefox cancela o arquivo que ainda baixava assim que a pessoa vai para outro endereço
        const { target, storage, fire, leave, reloads } = setup();
        reloadOnPreloadError(target, storage);

        leave();
        // tratado aqui: se seguisse adiante, o roteador recarregaria a página do mesmo jeito
        expect(fire()).toBe(true);
        expect(reloads()).toBe(0);
    });

    test('volta a recarregar se a pessoa desistiu de sair', async () => {
        const { target, storage, fire, leave, reloads } = setup();
        reloadOnPreloadError(target, storage);
        leave();

        setSystemTime(new Date(Date.now() + 60_000));
        try {
            fire();
        } finally {
            setSystemTime();
        }
        await Bun.sleep(5);
        expect(reloads()).toBe(1);
    });

    test('a função devolvida remove o listener', () => {
        const { target, storage, listeners } = setup();
        reloadOnPreloadError(target, storage)();

        expect(listeners.size).toBe(0);
    });

    test('sem storage não registra o listener, para não recarregar em loop', () => {
        const { target, listeners } = setup();
        reloadOnPreloadError(target, null);

        expect(listeners.size).toBe(0);
    });
});

describe('arquivo entregue vazio porque a recarga assumiu a falha', () => {
    test('o que chegou passa direto', async () => {
        expect(await untilReload('arquivo')).toBe('arquivo');
    });

    test('espera a recarga, mas não para sempre', async () => {
        const waiting = Promise.resolve(untilReload(undefined, 30)).then(
            () => 'chegou',
            (error: Error) => error.message
        );
        expect(await Promise.race([waiting, Bun.sleep(5).then(() => 'esperando')])).toBe(
            'esperando'
        );
        expect(await waiting).toBe('O arquivo não baixou');
    });
});
