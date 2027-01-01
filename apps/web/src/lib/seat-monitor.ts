/**
 * Monitor de vagas. O código (256 bits) nunca sai do aparelho. Dele saem, por turma, uma chave e
 * uma inscrição de aviso diferentes: o servidor não consegue saber quais turmas são da mesma
 * pessoa. A lista para religar os avisos vai num cofre cifrado aqui. Sem cookie nem sessão.
 */
import { STORAGE_KEYS, storedValue } from '#/lib/local-storage';

export interface MonitorState {
    visible: boolean;
    open: boolean;
    /** desligado pelo painel: nada funciona e nada é enviado */
    disabled: boolean;
    /** o painel pede login na tela; o servidor do monitor continua sem sessão */
    require_login: boolean;
    popup_title: string;
    popup_text: string;
    /** próxima extraordinária mostrada no aviso de fechado */
    next: { semester: string; starts_at: string | null; ends_at: string | null };
    registrations: boolean;
    closed_message: string;
    testing: boolean;
    semester: string;
    period: string | null;
    starts_at: string | null;
    ends_at: string | null;
    interval_minutes: number;
    max_targets: number;
    last_check: string | null;
    keys: { sealing: string; vapid: string } | null;
}

export interface OfferClass {
    number: string;
    schedule: string | null;
    room: string | null;
    professors: string[];
    vacancies: number | null;
    occupied: number | null;
}

export interface OfferSubject {
    code: string;
    name: string;
    unit: string | null;
    classes: OfferClass[];
}

export interface Offer {
    semester: string;
    subjects: OfferSubject[];
}

export interface Watched {
    code: string;
    /** vazio: qualquer turma */
    number: string;
    name: string;
    on: boolean;
}

export interface Seats {
    number: string;
    vacancies: number;
    occupied: number;
    seen_at: string;
}

export interface SavedMonitor {
    code?: string;
    period?: string;
    hideIntro?: boolean;
    seenGuide?: boolean;
    classes?: Watched[];
}

export const savedMonitor = storedValue<SavedMonitor>(STORAGE_KEYS.SEAT_MONITOR, {});

export const SCOPE = '/monitor-de-vagas';
const BASE = '/api/seat-monitor';

export class MonitorError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message);
    }
}

/** As falhas do app já são frases para a pessoa; as do navegador chegam em inglês. */
export function explain(error: unknown): string {
    if (error instanceof Error && error.name === 'Error') return error.message;
    return error instanceof TypeError
        ? 'Sem conexão. Confira a internet e tente de novo.'
        : 'O navegador não conseguiu concluir. Feche o app, abra e tente de novo.';
}

export async function request<T>(
    path: string,
    options: { method?: string; box?: string; vault?: string; body?: unknown } = {}
): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.box) headers['X-Followw-Seat-Box'] = options.box;
    if (options.vault) headers['X-Followw-Seat-Vault'] = options.vault;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    // oxlint-disable-next-line no-restricted-globals -- o cliente comum mandaria a sessão junto
    const response = await fetch(BASE + path, {
        method: options.method ?? 'GET',
        credentials: 'omit',
        cache: 'no-store',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined
    });
    if (!response.ok) {
        const data: { detail?: unknown } | null = await response.json().catch(() => null);
        const detail =
            response.status === 429
                ? 'Muitas tentativas. Aguarde alguns minutos.'
                : typeof data?.detail === 'string'
                  ? data.detail
                  : 'Não foi possível falar com o monitor.';
        throw new MonitorError(detail, response.status);
    }
    const result: T = response.status === 204 ? undefined : await response.json();
    return result;
}

const toBase64Url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

export const fromBase64Url = (value: string) =>
    Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** ECDH P-256 + HKDF + AES-GCM: só a chave privada do carteiro abre. */
export async function seal(subscription: unknown, sealingKey: string): Promise<string> {
    const receiver = await crypto.subtle.importKey(
        'raw',
        fromBase64Url(sealingKey),
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
    );
    const sender = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
        'deriveBits'
    ]);
    const shared = await crypto.subtle.deriveBits(
        { name: 'ECDH', public: receiver },
        sender.privateKey,
        256
    );
    const material = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(0),
            info: new TextEncoder().encode('followw:seat-ticket:v1')
        },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(JSON.stringify(subscription))
    );
    const publicKey = await crypto.subtle.exportKey('raw', sender.publicKey);
    return toBase64Url(
        new Uint8Array([...new Uint8Array(publicKey), ...iv, ...new Uint8Array(body)])
    );
}

export type Platform = 'ios' | 'android' | 'desktop';

export function platform(): Platform {
    const agent = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1))
        return 'ios';
    return /Android/.test(agent) ? 'android' : 'desktop';
}

export const installed = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const pushSupported = () =>
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const permission = (): NotificationPermission | 'unsupported' =>
    pushSupported() ? Notification.permission : 'unsupported';

export async function allowNotifications(): Promise<void> {
    if (!pushSupported())
        throw new Error('Este navegador não tem notificações. Veja o passo a passo.');
    if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('As notificações estão bloqueadas. Siga o passo a passo para liberar.');
}

const hex = (bytes: ArrayBuffer) =>
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

export const newCode = () => hex(crypto.getRandomValues(new Uint8Array(32)).buffer);

export const classId = (item: { code: string; number: string }) => `${item.code}-${item.number}`;

export const boxKey = async (code: string, item: { code: string; number: string }) =>
    hex(await digest(`followw:box:v1:${code}:${classId(item)}`));

export const vaultKey = async (code: string) => hex(await digest(`followw:vault:v1:${code}`));

const vaultCipher = async (code: string) =>
    crypto.subtle.importKey(
        'raw',
        await digest(`followw:vault-data:v1:${code}`),
        'AES-GCM',
        false,
        ['encrypt', 'decrypt']
    );

/** Tamanho fixo: o cofre não revela nem quantas turmas a pessoa acompanha. */
const VAULT_BYTES = 4096;

export async function lockVault(code: string, classes: Watched[]): Promise<string> {
    const text = new TextEncoder().encode(JSON.stringify(classes));
    const padded = new Uint8Array(Math.max(VAULT_BYTES, text.length)).fill(32);
    padded.set(text);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await vaultCipher(code),
        padded
    );
    return toBase64Url(new Uint8Array([...iv, ...new Uint8Array(body)]));
}

export async function openVault(code: string, data: string): Promise<Watched[]> {
    const bytes = fromBase64Url(data);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        await vaultCipher(code),
        bytes.slice(12)
    );
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- o AES-GCM só abre o que este app cifrou
    return JSON.parse(new TextDecoder().decode(plain)) as Watched[];
}

const scopeOf = (name: string) => `${SCOPE}/aviso/${name}`;

/** Um service worker por turma: cada um tem o próprio endereço de aviso. */
async function worker(name: string): Promise<ServiceWorkerRegistration> {
    const registration = await navigator.serviceWorker.register('/monitor-sw.js', {
        scope: scopeOf(name)
    });
    if (registration.active) return registration;
    const pending = registration.installing ?? registration.waiting;
    await new Promise<void>((resolve, reject) => {
        if (!pending) return resolve();
        const timer = setTimeout(() => reject(new Error('O navegador demorou a ativar.')), 15000);
        pending.addEventListener('statechange', () => {
            if (pending.state !== 'activated') return;
            clearTimeout(timer);
            resolve();
        });
    });
    return registration;
}

/** Inscreve aquela turma no aviso e devolve o endereço lacrado. */
export async function createTicket(
    name: string,
    keys: { sealing: string; vapid: string }
): Promise<string> {
    await allowNotifications();
    const registration = await worker(name);
    const options = { userVisibleOnly: true, applicationServerKey: fromBase64Url(keys.vapid) };
    let subscription: PushSubscription;
    try {
        subscription = await registration.pushManager.subscribe(options);
    } catch {
        // Inscrição antiga com outra chave: refaz.
        await (await registration.pushManager.getSubscription())?.unsubscribe();
        subscription = await registration.pushManager.subscribe(options);
    }
    const { endpoint, keys: secrets } = subscription.toJSON();
    return seal({ endpoint, p256dh: secrets?.p256dh, auth: secrets?.auth }, keys.sealing);
}

/** Cancela as inscrições do monitor; sem nome, todas. */
export async function dropWorkers(name?: string): Promise<void> {
    if (!('serviceWorker' in navigator)) return;
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(
        registrations.map(async (registration) => {
            const { pathname } = new URL(registration.scope);
            if (name ? pathname !== scopeOf(name) : !pathname.startsWith(SCOPE)) return;
            await (await registration.pushManager?.getSubscription())?.unsubscribe();
            await registration.unregister();
        })
    );
}

/** Há inscrição ativa para a turma? Sem ela, foi parada pela própria notificação. */
export async function hasWorker(name: string): Promise<boolean> {
    if (!('serviceWorker' in navigator)) return false;
    const registrations = await navigator.serviceWorker.getRegistrations();
    return registrations.some((item) => new URL(item.scope).pathname === scopeOf(name));
}

/** Cadastra (ou renova) a caixa de uma turma. */
export async function watch(
    code: string,
    item: Watched,
    keys: { sealing: string; vapid: string }
): Promise<void> {
    const ticket = await createTicket(classId(item), keys);
    await request('/boxes', {
        method: 'PUT',
        box: await boxKey(code, item),
        body: { ticket, code: item.code, number: item.number }
    });
}

export async function unwatch(code: string, item: Watched): Promise<void> {
    await request('/boxes', { method: 'DELETE', box: await boxKey(code, item) });
    await dropWorkers(classId(item));
}

export async function saveVault(code: string, classes: Watched[]): Promise<void> {
    await request('/vault', {
        method: 'PUT',
        vault: await vaultKey(code),
        body: { data: await lockVault(code, classes) }
    });
}

type Keys = { sealing: string; vapid: string };

/** Com `delay`, o aviso sai depois: dá tempo de fechar o navegador. */
export async function sendTest(keys: Keys, delay = 0): Promise<void> {
    const ticket = await createTicket('teste', keys);
    const { status } = await request<{ status: string }>('/test', {
        method: 'POST',
        body: { ticket, delay }
    });
    if (status !== 'sent' && status !== 'scheduled')
        throw new Error('O serviço de notificações não aceitou o teste.');
}

const DEVICE = 'teste-aparelho';

/** Ambiente local: este aparelho aceita (ou deixa de aceitar) os testes disparados pelo painel. */
export async function receiveTests(keys: Keys): Promise<void> {
    await request('/devices', {
        method: 'POST',
        body: { ticket: await createTicket(DEVICE, keys) }
    });
}

export async function stopReceivingTests(keys: Keys): Promise<void> {
    await request('/devices', {
        method: 'DELETE',
        body: { ticket: await createTicket(DEVICE, keys) }
    });
    await dropWorkers(DEVICE);
}

export const SIGAA_URL = 'https://sigaa.unb.br/sigaa/';

// o mesmo cofre de cache em que o service worker anota os avisos recebidos
const HISTORY = 'followw-monitor-avisos';

export interface Received {
    title: string;
    body: string;
    at: number;
}

export async function receivedNotices(): Promise<Received[]> {
    const cache = await globalThis.caches?.open(HISTORY);
    const saved = await cache?.match('/monitor-de-vagas/historico');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- gravado só pelo service worker do monitor
    return saved ? ((await saved.json()) as Received[]) : [];
}

/** Apaga o que houver no servidor e neste aparelho. */
export async function eraseMonitor(): Promise<void> {
    const { code, classes = [] } = savedMonitor.getSnapshot();
    if (code) {
        for (const item of classes)
            // oxlint-disable-next-line eslint/no-await-in-loop -- uma por vez, para não esbarrar no limite de pedidos
            await request('/boxes', { method: 'DELETE', box: await boxKey(code, item) });
        await request('/vault', { method: 'DELETE', vault: await vaultKey(code) });
    }
    await forgetMonitor(true);
}

/** Esquece código e turmas no aparelho; no fim do período as preferências ficam. */
export async function forgetMonitor(everything = false): Promise<void> {
    const { hideIntro, seenGuide } = savedMonitor.getSnapshot();
    savedMonitor.set(everything ? {} : { hideIntro, seenGuide });
    await globalThis.caches?.delete(HISTORY).catch(() => undefined);
    await dropWorkers().catch(() => undefined);
}
