/** O lado do servidor de `api/sealed.py`, para os testes. */
const text = (value: string) => new TextEncoder().encode(value);
const CONTEXT = 'followw-document-v1';
const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;

export async function sealFor(header: string, kind: string, content: string) {
    const point = Uint8Array.from(atob(header), (char) => char.charCodeAt(0));
    const peer = await crypto.subtle.importKey('raw', point, CURVE, false, []);
    const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
    const server = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const secret = await crypto.subtle.deriveBits(
        { name: 'ECDH', public: peer },
        pair.privateKey,
        256
    );
    const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(),
            info: new Uint8Array([...text(CONTEXT), ...point, ...server])
        },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
    );
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const body = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce, additionalData: text(CONTEXT + kind) },
        key,
        text(content)
    );
    return new Uint8Array([...server, ...nonce, ...new Uint8Array(body)]);
}
