"""Lacre do endereço de aviso e Web Push (RFC 8291/8188) com VAPID (RFC 8292).

Só o carteiro importa este módulo para abrir e entregar. O Followw nunca tem a chave privada.
"""

import base64
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

TICKET_INFO = b"followw:seat-ticket:v1"
PUSH_HOSTS = ("fcm.googleapis.com", "web.push.apple.com")
PUSH_SUFFIXES = (
    ".push.services.mozilla.com",
    ".notify.windows.com",
    ".push.apple.com",
)


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def public_bytes(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def _point(data: bytes) -> ec.EllipticCurvePublicKey:
    return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), data)


def _hmac(key: bytes, data: bytes) -> bytes:
    return hmac.digest(key, data, hashlib.sha256)


def open_ticket(private: ec.EllipticCurvePrivateKey, ticket: str) -> dict[str, str]:
    """Envelope: chave efêmera (65) + iv (12) + AES-GCM. Só esta chave privada abre."""
    raw = unb64(ticket)
    shared = private.exchange(ec.ECDH(), _point(raw[:65]))
    key = HKDF(hashes.SHA256(), 32, salt=None, info=TICKET_INFO).derive(shared)
    data = json.loads(AESGCM(key).decrypt(raw[65:77], raw[77:], None))
    return {name: str(data[name]) for name in ("endpoint", "p256dh", "auth")}


def allowed_endpoint(endpoint: str) -> bool:
    """Só os serviços de push dos navegadores: o carteiro não chama endereço arbitrário."""
    url = urlsplit(endpoint)
    host = url.hostname or ""
    return (
        url.scheme == "https"
        and url.port in (None, 443)
        and not url.username
        and (host in PUSH_HOSTS or host.endswith(PUSH_SUFFIXES))
    )


def encrypt_payload(
    payload: bytes,
    p256dh: str,
    auth: str,
    *,
    sender: ec.EllipticCurvePrivateKey | None = None,
    salt: bytes | None = None,
) -> bytes:
    """Corpo `aes128gcm` que só o navegador dono da inscrição decifra."""
    receiver = unb64(p256dh)
    sender = sender or ec.generate_private_key(ec.SECP256R1())
    sender_public = public_bytes(sender)
    salt = salt or os.urandom(16)
    shared = sender.exchange(ec.ECDH(), _point(receiver))
    info = b"WebPush: info\x00" + receiver + sender_public
    ikm = _hmac(_hmac(unb64(auth), shared), info + b"\x01")
    prk = _hmac(salt, ikm)
    key = _hmac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _hmac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
    body = AESGCM(key).encrypt(nonce, payload + b"\x02", None)
    header = salt + (4096).to_bytes(4, "big") + bytes([len(sender_public)])
    return header + sender_public + body


def vapid_header(
    private: ec.EllipticCurvePrivateKey, endpoint: str, contact: str
) -> str:
    url = urlsplit(endpoint)
    claims = {
        "aud": f"{url.scheme}://{url.netloc}",
        "exp": int(time.time()) + 12 * 3600,
        "sub": contact,
    }
    signing = ".".join(
        b64(json.dumps(part, separators=(",", ":")).encode())
        for part in ({"typ": "JWT", "alg": "ES256"}, claims)
    )
    signature = private.sign(signing.encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(signature)
    token = f"{signing}.{b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"
    return f"vapid t={token}, k={b64(public_bytes(private))}"
