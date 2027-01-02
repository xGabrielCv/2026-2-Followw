import { expect, spyOn, test } from 'bun:test';

import { LocalVault, openLocal, sealLocal } from '#/lib/local-vault';

import { MemoryStorage } from '../helpers/memory-storage';

const key = () =>
    crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

test('gravação pode se recuperar de falha transitória sem perder alterações pendentes', async () => {
    const storage = new MemoryStorage();
    const vault = new LocalVault(storage, key);
    await vault.initialize();
    const write = spyOn(storage, 'setItem').mockImplementation(() => {
        throw new Error('Disco cheio');
    });
    vault.set('followw:settings:sintetico', { displayName: 'Mantido em memória' });
    const error = await vault.flush().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error && error.message).toContain('Falha ao salvar');
    write.mockRestore();
    await vault.flush();
    expect(vault.error).toBe(false);
    expect(vault.get('followw:settings:sintetico')).toEqual({ displayName: 'Mantido em memória' });
});

test('toques em sequência são gravados juntos, sem refazer o cofre a cada um', async () => {
    const storage = new MemoryStorage();
    const vault = new LocalVault(storage, key);
    await vault.initialize();
    const write = spyOn(storage, 'setItem');
    for (let count = 1; count <= 20; count++) vault.set('followw:settings:sintetico', { count });
    await vault.flush();
    expect(write.mock.calls.length).toBeLessThanOrEqual(2);
    write.mockRestore();
    await vault.refresh();
    expect(vault.get('followw:settings:sintetico')).toEqual({ count: 20 });
});

test('guardar uma coisa não troca as outras: a tela que as usa não recomeça', async () => {
    const storage = new MemoryStorage();
    const device = await key();
    const vault = new LocalVault(storage, async () => device);
    await vault.initialize();
    vault.set('followw:schedule-plans:1', { plans: [{ id: 'a' }] });
    const plans = vault.get('followw:schedule-plans:1');
    await vault.flush();
    vault.set('followw:settings:1', { theme: 'dark' });
    await vault.flush();
    expect(vault.get('followw:schedule-plans:1')).toBe(plans);
    await vault.refresh();
    expect(vault.get('followw:schedule-plans:1')).toBe(plans);
    // o que outra aba mudou de verdade continua chegando
    const other = new LocalVault(storage, async () => device);
    await other.initialize();
    other.set('followw:schedule-plans:1', { plans: [] });
    await other.flush();
    await vault.refresh();
    expect(vault.get('followw:schedule-plans:1')).toEqual({ plans: [] });
});

test('duas instâncias preservam e enxergam as alterações distintas ao gravar', async () => {
    const storage = new MemoryStorage();
    const device = await key();
    const a = new LocalVault(storage, async () => device);
    const b = new LocalVault(storage, async () => device);
    await a.initialize();
    await b.initialize();
    a.set('followw:settings:a', { note: 'A' });
    await a.flush();
    b.set('followw:settings:b', { note: 'B' });
    await b.flush();
    expect(b.get('followw:settings:a')).toEqual({ note: 'A' });
    expect(b.get('followw:settings:b')).toEqual({ note: 'B' });
});

test('migra texto antigo sem perder dados e grava somente conteúdo cifrado', async () => {
    const storage = new MemoryStorage();
    storage.setItem('followw:settings:251000001', JSON.stringify({ displayName: 'Sintético' }));
    const device = await key();
    const vault = new LocalVault(storage, async () => device);
    await vault.initialize();
    expect(storage.getItem('followw:settings:251000001')).toBeNull();
    const sealed = storage.getItem('followw:encrypted-vault')!;
    expect(sealed).not.toContain('251000001');
    expect(sealed).not.toContain('Sintético');
    const restored = new LocalVault(storage, async () => device);
    await restored.initialize();
    expect(restored.get('followw:settings:251000001')).toEqual({ displayName: 'Sintético' });
});

test('nonce muda, contexto isola conteúdo e chave não pode ser exportada', async () => {
    const device = await key();
    const first = await sealLocal({ grade: 'SS' }, 'cache', device);
    const second = await sealLocal({ grade: 'SS' }, 'cache', device);
    expect(first).not.toBe(second);
    expect(await openLocal(first, 'cache', device)).toEqual({ grade: 'SS' });
    expect(
        await openLocal(first, 'preferences', device).then(
            () => false,
            () => true
        )
    ).toBe(true);
    expect(
        await openLocal(first, 'cache', await key()).then(
            () => false,
            () => true
        )
    ).toBe(true);
    expect(
        await crypto.subtle.exportKey('raw', device).then(
            () => false,
            () => true
        )
    ).toBe(true);
});

test('não apaga dados antigos se migração ou chave falhar', async () => {
    const storage = new MemoryStorage();
    storage.setItem('followw:events:251000001', '[1]');
    const vault = new LocalVault(storage, async () => {
        throw new Error('bloqueado');
    });
    expect(
        await vault.initialize().then(
            () => false,
            () => true
        )
    ).toBe(true);
    expect(storage.getItem('followw:events:251000001')).toBe('[1]');
});

test('respeita retenção por registro e isola configurações de contas', async () => {
    const storage = new MemoryStorage();
    const device = await key();
    const ancient = Date.now() - 91 * 86400_000;
    storage.setItem(
        'followw:encrypted-vault',
        await sealLocal(
            {
                'followw:settings:251000001': { savedAt: ancient, value: { name: 'Antigo' } }
            },
            'preferences',
            device
        )
    );
    const vault = new LocalVault(storage, async () => device);
    await vault.initialize();
    expect(vault.get('followw:settings:251000001')).toBeNull();
    vault.set('followw:settings:252000002', { name: 'Outra conta' });
    await vault.flush();
    expect(vault.get('followw:settings:251000001')).toBeNull();
    expect(vault.get('followw:settings:252000002')).toEqual({ name: 'Outra conta' });
});

test('corrupção não substitui arquivo existente por vazio', async () => {
    const storage = new MemoryStorage();
    storage.setItem('followw:encrypted-vault', 'v1.invalido.adulterado');
    const vault = new LocalVault(storage, key);
    expect(
        await vault.initialize().then(
            () => false,
            () => true
        )
    ).toBe(true);
    expect(storage.getItem('followw:encrypted-vault')).toBe('v1.invalido.adulterado');
});

test('cofre ilegível: recomeçar volta a salvar, com o que foi feito desde a abertura', async () => {
    const storage = new MemoryStorage();
    storage.setItem('followw:encrypted-vault', 'v1.invalido.adulterado');
    const vault = new LocalVault(storage, key);
    let warnings = 0;
    vault.subscribe(() => warnings++);
    await vault.initialize().catch(() => {});
    expect([vault.unreadable, vault.error, warnings]).toEqual([true, true, 1]);
    vault.set('followw:marks', { aula: 'falta' });
    await vault.startOver();
    expect([vault.unreadable, vault.error, warnings]).toEqual([false, false, 2]);

    const reopened = new LocalVault(storage, async () => vault['key']!);
    await reopened.initialize();
    expect(reopened.get('followw:marks')).toEqual({ aula: 'falta' });
    // cofre que abre não é descartado por engano
    await reopened.startOver();
    expect(reopened.get('followw:marks')).toEqual({ aula: 'falta' });
});

test('chave perdida: a tela que já estava aberta é avisada, e Entendi tira o aviso', async () => {
    const storage = new MemoryStorage();
    // o mesmo que `deviceKey` faz ao criar outra chave com um cofre antigo guardado
    const vault = new LocalVault(storage, async () => {
        storage.setItem('followw:device-key-lost', 'true');
        return key();
    });
    const seen: boolean[] = [];
    vault.subscribe(() => seen.push(vault.keyLost));
    await vault.initialize();
    expect(seen).toEqual([true]);
    vault.acknowledgeKeyLoss();
    expect(seen).toEqual([true, false]);
    expect(vault.error).toBe(false);
});

test('sem a chave do aparelho (IndexedDB bloqueado), recomeçar não se oferece nem apaga nada', async () => {
    const storage = new MemoryStorage();
    storage.setItem('followw:encrypted-vault', 'v1.guardado.antes');
    const vault = new LocalVault(storage, () => Promise.reject(new Error('bloqueado')));
    await vault.initialize().catch(() => {});
    expect([vault.unreadable, vault.error]).toEqual([false, true]);
    await vault.startOver();
    expect(storage.getItem('followw:encrypted-vault')).toBe('v1.guardado.antes');
});

test('registro legado ilegível é preservado cifrado para recuperação e limpeza acadêmica', async () => {
    const storage = new MemoryStorage();
    const source = 'followw:settings:251000001';
    storage.setItem(source, '{"nota":"SS",incompleto');
    const device = await key();
    const vault = new LocalVault(storage, async () => device);
    await vault.initialize();
    expect(storage.getItem(source)).toBeNull();
    const sealed = storage.getItem('followw:encrypted-vault')!;
    expect(sealed).not.toContain('nota');
    expect(sealed).not.toContain('251000001');
    const restored = new LocalVault(storage, async () => device);
    await restored.initialize();
    expect(restored.get(`followw:recovery:${source}`)).toEqual({
        sourceKey: source,
        raw: '{"nota":"SS",incompleto'
    });
    restored.clearNonCredentials();
    await restored.flush();
    expect(restored.get(`followw:recovery:${source}`)).toBeNull();
});

test('cifras adulteradas são recusadas e IVs não se repetem no lote', async () => {
    const device = await key();
    const records = await Promise.all(
        Array.from({ length: 256 }, () => sealLocal({ grade: 'SS' }, 'grades', device))
    );
    expect(new Set(records.map((record) => record.split('.')[1])).size).toBe(256);
    const parts = records[0].split('.');
    const bytes = Uint8Array.from(atob(parts[2]), (char) => char.charCodeAt(0));
    bytes[0] = bytes[0] ^ 1;
    parts[2] = btoa(String.fromCharCode(...bytes));
    expect(
        await openLocal(parts.join('.'), 'grades', device).then(
            () => false,
            () => true
        )
    ).toBe(true);
});

test('abertura limpa do cofre já cifrado não regrava o localStorage', async () => {
    const storage = new MemoryStorage();
    const device = await key();
    const first = new LocalVault(storage, async () => device);
    await first.initialize();
    first.set('followw:settings:sintetico', { ok: true });
    await first.flush();

    const write = spyOn(storage, 'setItem');
    const second = new LocalVault(storage, async () => device);
    await second.initialize();
    expect(write.mock.calls.length).toBe(0);
    expect(second.get('followw:settings:sintetico')).toEqual({ ok: true });
    write.mockRestore();
});
