"""Carteiro: abre o envelope e entrega o aviso. Não tem banco, não guarda e não registra nada.

Roda como processo separado da API, com a própria chave em `.local/courier/` (ou `COURIER_DIR`).
Quem guarda o envelope (o Followw) não o abre; quem o abre (este processo) não guarda.
"""

import asyncio
import hmac
import json
import os
import secrets
from pathlib import Path

import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from courier import crypto

CONTACT = os.environ.get(
    "COURIER_CONTACT", "https://github.com/xGabrielCv/2026-2-Followw"
)


def directory() -> Path:
    default = Path(__file__).parents[3] / ".local" / "courier"
    return Path(os.environ.get("COURIER_DIR", default))


def _private_key(path: Path) -> ec.EllipticCurvePrivateKey:
    if not path.exists():
        key = ec.generate_private_key(ec.SECP256R1())
        path.write_bytes(
            key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
        )
    return serialization.load_pem_private_key(path.read_bytes(), password=None)


class Delivery(BaseModel):
    ticket: str = Field(max_length=4096)
    message: dict[str, str]
    ttl: int = Field(default=900, ge=0, le=86400)


def create_app(
    folder: Path | None = None, transport: httpx.AsyncBaseTransport | None = None
) -> FastAPI:
    folder = folder or directory()
    folder.mkdir(parents=True, exist_ok=True)
    sealing = _private_key(folder / "sealing.pem")
    vapid = _private_key(folder / "vapid.pem")
    token_file = folder / "token"
    if not token_file.exists():
        token_file.write_text(secrets.token_hex(32), encoding="ascii")
    token = os.environ.get("SEAT_COURIER_TOKEN") or (
        token_file.read_text(encoding="ascii").strip()
    )
    client = httpx.AsyncClient(timeout=15, follow_redirects=False, transport=transport)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.get("/keys")
    async def keys() -> dict[str, str]:
        return {
            "sealing": crypto.b64(crypto.public_bytes(sealing)),
            "vapid": crypto.b64(crypto.public_bytes(vapid)),
        }

    @app.post("/deliver")
    async def deliver(
        body: Delivery, x_courier_token: str | None = Header(default=None)
    ) -> dict[str, str]:
        if not hmac.compare_digest((x_courier_token or "").encode(), token.encode()):
            raise HTTPException(401)
        try:
            subscription = await asyncio.to_thread(
                crypto.open_ticket, sealing, body.ticket
            )
            endpoint = subscription["endpoint"]
            if not crypto.allowed_endpoint(endpoint):
                return {"status": "gone"}
            payload = json.dumps(body.message, ensure_ascii=False).encode()[:3000]
            content = crypto.encrypt_payload(
                payload, subscription["p256dh"], subscription["auth"]
            )
        except Exception:  # noqa: BLE001 — envelope ilegível: não há a quem entregar
            return {"status": "gone"}
        try:
            response = await client.post(
                endpoint,
                content=content,
                headers={
                    "Authorization": crypto.vapid_header(vapid, endpoint, CONTACT),
                    "Content-Encoding": "aes128gcm",
                    "Content-Type": "application/octet-stream",
                    "TTL": str(body.ttl),
                    "Urgency": "high",
                },
            )
        except httpx.HTTPError:
            return {"status": "retry"}
        if response.status_code in (404, 410):
            return {"status": "gone"}
        if response.status_code in (200, 201, 202):
            return {"status": "sent"}
        return {"status": "retry" if response.status_code >= 429 else "refused"}

    return app
