/**
 * Monitor de vagas. O navegador gera o código (256 bits), lacra o próprio endereço de aviso com a
 * chave do carteiro e só então envia. O Followw guarda o lacre e não consegue abri-lo. As chamadas
 * não levam cookie nem sessão.
 */
import { STORAGE_KEYS, storedValue } from '#/lib/local-storage';

export interface MonitorState {
    visible: boolean;
    open: boolean;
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

export interface SearchClass {
    number: string;
    schedule: string | null;
    vacancies: number | null;
    occupied: number | null;
}

export interface SearchSubject {
    code: string;
    name: string;
    in_course: boolean;
    classes: SearchClass[];
}

export interface Target {
    code: string;
    number: string;
    name: string;
    enabled: boolean;
    seats?: { number: string; open: boolean; seen_at: string }[];
}

export interface Alert {
    paused: boolean;
    targets: Target[];
}

export interface SavedMonitor {
    code?: string;
    period?: string;
    hideIntro?: boolean;
    /** turmas escolhidas antes de ativar as notificações */
    draft?: Target[];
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

export async function request<T>(
    path: string,
    options: { method?: string; code?: string; body?: unknown } = {}
): Promise<T> {
    const headers: Record<string, string> = {};
    if (options.code) headers['X-Followw-Seat-Alert'] = options.code;
    if (options.body) headers['Content-Type'] = 'application/json';
    // Fetch direto de propósito: o cliente comum manda cookies, e o monitor não pode recebê-los.
    // oxlint-disable-next-line no-restricted-globals
    const response = await fetch(`${BASE}${path}`, {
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

/** Service worker próprio do monitor: a inscrição de aviso não serve para mais nada no app. */
async function worker(): Promise<ServiceWorkerRegistration> {
    const registration = await navigator.serviceWorker.register('/monitor-sw.js', {
        scope: SCOPE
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

/** Pede a permissão, inscreve o navegador e devolve o lacre pronto para enviar. */
export async function createTicket(keys: { sealing: string; vapid: string }): Promise<string> {
    if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('As notificações estão bloqueadas. Siga o passo a passo para liberar.');
    const registration = await worker();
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

/** Cancela a inscrição e remove o service worker do monitor. */
export async function disableNotifications(): Promise<void> {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration(SCOPE);
    if (!registration?.scope.endsWith(SCOPE)) return;
    await (await registration.pushManager?.getSubscription())?.unsubscribe();
    await registration.unregister();
}

/** Esquece o código e as turmas; a preferência sobre o aviso inicial fica. */
export async function forgetMonitor(): Promise<void> {
    const { hideIntro } = savedMonitor.getSnapshot();
    savedMonitor.set({ hideIntro });
    await disableNotifications().catch(() => undefined);
}
