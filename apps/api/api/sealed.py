"""Documentos do aluno cifrados até o navegador, sem deixar o conteúdo para trás.

O navegador gera um par ECDH P-256 a cada pedido e manda só a chave pública. A resposta vai
em AES-256-GCM com uma chave derivada (HKDF-SHA256) que ninguém no caminho tem: proxy, túnel
e registros de borda só veem bytes cifrados. O par do servidor é descartado em seguida.
"""

import base64
import binascii
import os
import sys
from typing import Annotated

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import Header, HTTPException, Response

from api.inline import inline

KEY_HEADER = "X-Document-Key"
CONTEXT = b"followw-document-v1"
_POINT_BYTES = 65
# onde começa o conteúdo dentro de um objeto `bytes` do CPython
_BYTES_OFFSET = sys.getsizeof(b"") - 1


def client_key(
    value: Annotated[str | None, Header(alias=KEY_HEADER, max_length=128)] = None,
) -> ec.EllipticCurvePublicKey:
    """A chave pública do navegador. Sem ela o documento nem é buscado no SIGAA."""
    try:
        raw = base64.b64decode(value or "", validate=True)
        if len(raw) != _POINT_BYTES:
            raise ValueError
        return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)
    except binascii.Error, ValueError:
        raise HTTPException(
            status_code=400,
            detail="Chave do documento ausente ou inválida. Atualize o app.",
        ) from None


ClientKeyDep = Annotated[ec.EllipticCurvePublicKey, inline(client_key)]


def wipe(content: bytes | bytearray) -> None:
    """Zera o conteúdo no próprio lugar. Use só em buffer que ninguém mais vai ler."""
    if isinstance(content, bytearray):
        content[:] = bytes(len(content))
    elif len(content) > 1 and sys.implementation.name == "cpython":
        import ctypes

        # `bytes` de 0 ou 1 byte são compartilhados pelo interpretador: nunca tocar
        ctypes.memset(id(content) + _BYTES_OFFSET, 0, len(content))


def seal(
    content: bytes | bytearray,
    kind: str,
    key: ec.EllipticCurvePublicKey,
    response: Response,
) -> Response:
    """Cifra, apaga o original e devolve `chave do servidor | nonce | cifrado`."""
    ephemeral = ec.generate_private_key(ec.SECP256R1())
    server_point = ephemeral.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    client_point = key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    secret = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=None,
        info=CONTEXT + client_point + server_point,
    ).derive(ephemeral.exchange(ec.ECDH(), key))
    nonce = os.urandom(12)
    try:
        sealed = AESGCM(secret).encrypt(nonce, content, CONTEXT + kind.encode())
    finally:
        wipe(secret)
        wipe(content)
    document = Response(
        server_point + nonce + sealed,
        media_type="application/octet-stream",
        headers={
            "Cache-Control": "no-store, no-transform",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "X-Content-Type-Options": "nosniff",
        },
    )
    document.raw_headers.extend(
        (name, value) for name, value in response.raw_headers if name == b"set-cookie"
    )
    return document
