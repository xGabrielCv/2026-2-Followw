import { get, update } from 'idb-keyval';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const VAULT_KEY = 'followw:encrypted-vault';
const KEY_ID = 'followw-device-key-v1';
export const RETENTION_KEY = 'followw:retention-days';
export const RETENTION_DAYS = [7, 30, 90, 400] as const;
export const DEFAULT_RETENTION_DAYS = 30;
/** O navegador apagou a chave do aparelho; fica até a pessoa ler o aviso. */
const KEY_LOST = 'followw:device-key-lost';
/** `{}` cifrado: versão, IV de 12 bytes e 2 bytes com o selo de 16, em base64. */
const EMPTY_VAULT_LENGTH = 'v1.'.length + 16 + '.'.length + 24;
const DAY = 86400_000;
const PUBLIC_KEYS = new Set([
    'followw:theme',
    'followw:layout',
    // preferência de tamanho: precisa ser lida antes de a tela aparecer
    'followw:scale',
    'followw:scale-default',
    'followw:stats-source',
    'followw:install-dismissed',
    'followw:analytics-consent',
    'followw:cache-epoch',
    'followw:session-version',
    'followw:whats-new-seen',
    'followw:update-popups',
    KEY_LOST,
    RETENTION_KEY
]);

export const publicStorageKey = (key: string) => PUBLIC_KEYS.has(key);
const credentialKey = (key: string) =>
    /^followw:(author|reviews|support|material-quota|seat-monitor)(:|$)/.test(
        key.replace(/^followw:recovery:/, '')
    );

export function retentionDays(storage?: Storage): number {
    try {
        const days = Number(storage?.getItem(RETENTION_KEY));
        return RETENTION_DAYS.some((value) => value === days) ? days : DEFAULT_RETENTION_DAYS;
    } catch {
        return DEFAULT_RETENTION_DAYS;
    }
}

const encode = (bytes: Uint8Array) => {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
};
const decode = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

/**
 * Chave nova: nada do que a antiga cifrou abre mais, aqui ou em outro lugar. Sem espaço no aparelho, o
 * navegador pode apagar o IndexedDB, onde a chave fica, e manter o resto; o cofre que sobrou travaria o
 * app para sempre.
 */
function dropUnreadable() {
    try {
        const sealed = localStorage.getItem(VAULT_KEY);
        if (sealed === null) return;
        localStorage.removeItem(VAULT_KEY);
        // cofre vazio: nada se perdeu, e o aviso só assustaria
        if (sealed.length > EMPTY_VAULT_LENGTH) localStorage.setItem(KEY_LOST, 'true');
    } catch {
        // sem localStorage não há cofre para descartar
    }
}

export async function deviceKey(): Promise<CryptoKey> {
    const existing = await get<CryptoKey>(KEY_ID);
    if (existing) return existing;
    const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt'
    ]);
    let isNew = false;
    await update<CryptoKey>(KEY_ID, (current) => {
        isNew = current === undefined;
        return current ?? created;
    });
    if (isNew) dropUnreadable();
    return (await get<CryptoKey>(KEY_ID))!;
}

export async function sealLocal(value: unknown, context: string, key?: CryptoKey): Promise<string> {
    key ??= await deviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(`followw:v1:${context}`) },
        key,
        encoder.encode(JSON.stringify(value))
    );
    return `v1.${encode(iv)}.${encode(new Uint8Array(bytes))}`;
}

export async function openLocal(value: string, context: string, key?: CryptoKey): Promise<unknown> {
    key ??= await deviceKey();
    const [version, iv, body, extra] = value.split('.');
    if (version !== 'v1' || !iv || !body || extra || decode(iv).length !== 12)
        throw new Error('Formato local inválido');
    const bytes = await crypto.subtle.decrypt(
        {
            name: 'AES-GCM',
            iv: decode(iv),
            additionalData: encoder.encode(`followw:v1:${context}`)
        },
        key,
        decode(body)
    );
    return JSON.parse(decoder.decode(bytes));
}

interface Entry {
    value: unknown;
    savedAt: number;
}
type Values = Record<string, Entry>;
type Change = { key: string; entry?: Entry } | { clear: true };

function applyChanges(values: Values, changes: Change[]) {
    for (const change of changes) {
        if ('clear' in change) values = {};
        else if (change.entry) values[change.key] = change.entry;
        else delete values[change.key];
    }
    return values;
}

/**
 * O cofre é aberto de novo a cada gravação, e tudo nele volta como objeto novo. O que não mudou
 * continua sendo o mesmo objeto, senão toda tela que o usa acharia que mudou e recomeçaria.
 */
function keepUnchanged(next: Values, current: Values) {
    for (const [key, entry] of Object.entries(next)) {
        const known = current[key];
        if (
            known !== entry &&
            known?.savedAt === entry.savedAt &&
            JSON.stringify(known.value) === JSON.stringify(entry.value)
        )
            next[key] = known;
    }
    return next;
}

function validValues(value: unknown): value is Values {
    return (
        typeof value === 'object' &&
        value !== null &&
        !Array.isArray(value) &&
        Object.entries(value).every(
            ([key, item]) =>
                key.startsWith('followw:') &&
                typeof item === 'object' &&
                item !== null &&
                'savedAt' in item &&
                typeof item.savedAt === 'number' &&
                Number.isFinite(item.savedAt) &&
                'value' in item
        )
    );
}

/** Chave não exportável no IndexedDB; protege cópias em disco, não scripts da mesma origem. */
export class LocalVault {
    private values: Values = {};
    private initialized = false;
    private initializing?: Promise<void>;
    private changes: Change[] = [];
    private queue = Promise.resolve();
    private key?: CryptoKey;
    private listeners = new Set<() => void>();
    error = false;
    /** A chave abriu, mas o que está guardado não se lê: só recomeçar resolve. */
    unreadable = false;
    subscribe = (listener: () => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };
    private setError(value: boolean) {
        if (this.error === value) return;
        this.error = value;
        this.notify();
    }
    private notify() {
        for (const listener of this.listeners) listener();
    }
    get ready() {
        return this.initialized;
    }

    constructor(
        private readonly storage: Storage,
        private readonly loadKey = deviceKey
    ) {}

    initialize(): Promise<void> {
        return (this.initializing ??= this.restore());
    }

    private async read(): Promise<Values> {
        const saved = this.storage.getItem(VAULT_KEY);
        if (!saved) return {};
        const value = await openLocal(saved, 'preferences', this.key);
        if (!validValues(value)) throw new Error('Armazenamento local corrompido');
        return value;
    }

    private async restore() {
        try {
            this.key = await this.loadKey();
            // a perda da chave só se descobre aqui, com a tela já desenhada sem o aviso
            if (this.keyLost) this.notify();
            const values = await this.read().catch((error: unknown) => {
                this.unreadable = true;
                throw error;
            });
            const legacy: string[] = [];
            for (let index = 0; index < this.storage.length; index++) {
                const key = this.storage.key(index);
                if (
                    !key ||
                    !key.startsWith('followw:') ||
                    publicStorageKey(key) ||
                    key === VAULT_KEY
                )
                    continue;
                try {
                    const value: unknown = JSON.parse(this.storage.getItem(key)!);
                    if (!values[key]) values[key] = { value, savedAt: Date.now() };
                    legacy.push(key);
                } catch {
                    values[`followw:recovery:${key}`] = {
                        savedAt: Date.now(),
                        value: { sourceKey: key, raw: this.storage.getItem(key) }
                    };
                    legacy.push(key);
                }
            }
            const oldest = Date.now() - retentionDays(this.storage) * DAY;
            const hasExpired = Object.entries(values).some(
                ([key, entry]) => !credentialKey(key) && entry.savedAt <= oldest
            );
            this.values = { ...values, ...this.values };
            this.initialized = true;
            // Só regrava o cofre cifrado se houver migração, alteração pendente ou expiração real.
            if (legacy.length > 0 || this.changes.length > 0 || hasExpired) {
                await this.write(values);
                for (const key of legacy) this.storage.removeItem(key);
                await this.flush();
            }
        } catch {
            this.setError(true);
            throw new Error(
                'Não foi possível abrir o armazenamento protegido. Os dados existentes foram preservados.'
            );
        }
    }

    /** O navegador perdeu a chave, e o que havia aqui foi descartado: a pessoa precisa saber. */
    get keyLost() {
        return this.storage.getItem(KEY_LOST) !== null;
    }

    acknowledgeKeyLoss() {
        this.storage.removeItem(KEY_LOST);
        this.notify();
    }

    /** Descarta o cofre ilegível e começa outro, com o que foi feito desde que a página abriu. */
    async startOver() {
        if (!this.unreadable) return;
        this.storage.removeItem(VAULT_KEY);
        this.unreadable = false;
        this.initializing = undefined;
        await this.initialize();
        this.setError(false);
    }

    get(key: string): unknown {
        const entry = this.values[key];
        if (
            entry &&
            (credentialKey(key) || Date.now() - entry.savedAt < retentionDays(this.storage) * DAY)
        )
            return entry.value;
        if (entry) this.remove(key);
        // Leitura transitória para migração; nunca escreve novos dados em texto aberto.
        if (!this.initialized) {
            try {
                return JSON.parse(this.storage.getItem(key) ?? 'null');
            } catch {
                return null;
            }
        }
        return null;
    }

    set(key: string, value: unknown) {
        const entry = { value: JSON.parse(JSON.stringify(value)), savedAt: Date.now() };
        this.values[key] = entry;
        this.changes.push({ key, entry });
        this.schedule();
    }

    remove(key: string) {
        delete this.values[key];
        this.storage.removeItem(key);
        this.changes.push({ key });
        this.schedule();
    }

    clear() {
        this.values = {};
        this.changes.push({ clear: true });
        this.schedule();
    }

    /** Apaga o que é acadêmico e mantém as credenciais (autoria, avaliações, chamados). */
    clearNonCredentials() {
        for (const key of Object.keys(this.values)) if (!credentialKey(key)) this.remove(key);
    }

    /** Apaga o que é acadêmico de uma matrícula específica, preservando credenciais e outras contas. */
    clearRegistrationNonCredentials(registration: string) {
        const suffix = `:${registration}`;
        const infix = `:${registration}:`;
        const matches = (key: string) => key.endsWith(suffix) || key.includes(infix);
        for (const key of Object.keys(this.values)) {
            if (matches(key) && !credentialKey(key)) this.remove(key);
        }
        for (let i = this.storage.length - 1; i >= 0; i--) {
            const key = this.storage.key(i);
            if (key && key.startsWith('followw:') && matches(key) && !credentialKey(key)) {
                this.storage.removeItem(key);
            }
        }
    }

    private schedule() {
        if (!this.initialized) return;
        this.queue = this.queue
            .then(() => this.write())
            .catch(() => {
                this.setError(true);
            });
    }

    private async write(migration?: Values) {
        const persist = async () => {
            const count = this.changes.length;
            // a gravação anterior já levou tudo: não decifra nem cifra o cofre de novo
            if (!migration && !count) return;
            const values = applyChanges(
                { ...(await this.read()), ...migration },
                this.changes.slice(0, count)
            );
            const oldest = Date.now() - retentionDays(this.storage) * DAY;
            for (const [key, entry] of Object.entries(values))
                if (!credentialKey(key) && entry.savedAt <= oldest) delete values[key];
            const sealed = await sealLocal(values, 'preferences', this.key);
            this.storage.setItem(VAULT_KEY, sealed);
            this.changes.splice(0, count);
            this.values = applyChanges(keepUnchanged(values, this.values), this.changes);
            this.setError(false);
        };
        if (typeof navigator !== 'undefined' && navigator.locks)
            await navigator.locks.request(VAULT_KEY, persist);
        else await persist();
    }

    async flush() {
        if (this.initialized && this.changes.length) this.schedule();
        await this.queue;
        if (this.error) throw new Error('Falha ao salvar dados protegidos');
    }

    async refresh() {
        if (!this.initialized) return;
        await this.queue;
        try {
            this.values = applyChanges(keepUnchanged(await this.read(), this.values), this.changes);
        } catch {
            this.setError(true);
        }
    }
}

const vaults = new WeakMap<Storage, LocalVault>();
export function localVault(storage: Storage) {
    let vault = vaults.get(storage);
    if (!vault) {
        vault = new LocalVault(storage);
        vaults.set(storage, vault);
    }
    return vault;
}

export async function initializeLocalVault() {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return;
    await localVault(window.localStorage).initialize();
}

/** Limpeza do cache acadêmico sem perder as chaves das publicações e dos chamados do aluno. */
export async function clearAcademicData(storage: Storage) {
    const vault = localVault(storage);
    vault.clearNonCredentials();
    await vault.flush();
}
