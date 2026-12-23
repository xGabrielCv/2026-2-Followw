/**
 * Documentos do SIGAA cifrados até este navegador (ver `api/sealed.py`): um par ECDH novo a cada
 * pedido, chave AES-256-GCM derivada por HKDF e nada guardado.
 */

const CONTEXT = 'followw-document-v1';
const POINT_BYTES = 65;
const NONCE_BYTES = 12;
const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;

const text = (value: string) => new TextEncoder().encode(value);

export const DOCUMENT_KEY_HEADER = 'X-Document-Key';

export async function createDocumentKey(kind: string) {
    // a chave privada não é exportável: nem o próprio app consegue lê-la
    const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
    const point = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));

    return {
        header: btoa(String.fromCharCode(...point)),
        async open(sealed: ArrayBuffer): Promise<ArrayBuffer> {
            if (sealed.byteLength <= POINT_BYTES + NONCE_BYTES)
                throw new Error('O documento recebido está vazio.');
            const server = sealed.slice(0, POINT_BYTES);
            const nonce = sealed.slice(POINT_BYTES, POINT_BYTES + NONCE_BYTES);
            const peer = await crypto.subtle.importKey('raw', server, CURVE, false, []);
            const secret = await crypto.subtle.deriveBits(
                { name: 'ECDH', public: peer },
                pair.privateKey,
                256
            );
            const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, [
                'deriveKey'
            ]);
            new Uint8Array(secret).fill(0);
            const info = new Uint8Array([...text(CONTEXT), ...point, ...new Uint8Array(server)]);
            const key = await crypto.subtle.deriveKey(
                { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info },
                material,
                { name: 'AES-GCM', length: 256 },
                false,
                ['decrypt']
            );
            return crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: nonce, additionalData: text(CONTEXT + kind) },
                key,
                sealed.slice(POINT_BYTES + NONCE_BYTES)
            );
        }
    };
}
