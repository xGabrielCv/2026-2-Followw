"""Cliente do carteiro. A API só conhece o endereço dele e a senha de entrega."""

from pathlib import Path

import httpx

from api.core.config import settings
from api.http_pool import shared_ssl_context


def _token() -> str:
    if settings.seat_courier_token:
        return settings.seat_courier_token
    file = Path(__file__).parents[5] / ".local" / "courier" / "token"
    return file.read_text(encoding="ascii").strip() if file.exists() else ""


def _client(timeout: float) -> httpx.AsyncClient:
    # Montar o contexto TLS a cada pedido custa milissegundos de processador; o do processo serve.
    return httpx.AsyncClient(
        timeout=timeout, trust_env=False, verify=shared_ssl_context()
    )


class Courier:
    async def keys(self) -> dict[str, str] | None:
        try:
            async with _client(5) as client:
                response = await client.get(f"{settings.seat_courier_url}/keys")
                response.raise_for_status()
                return response.json()
        except httpx.HTTPError, ValueError:
            return None

    async def deliver(
        self, ticket: str, message: dict[str, str], ttl: int = 900
    ) -> str:
        """`sent`, `gone` (apagar o alerta), `retry` ou `refused`."""
        try:
            async with _client(25) as client:
                response = await client.post(
                    f"{settings.seat_courier_url}/deliver",
                    json={"ticket": ticket, "message": message, "ttl": ttl},
                    headers={"X-Courier-Token": _token()},
                )
                response.raise_for_status()
                return str(response.json()["status"])
        except httpx.HTTPError, ValueError, KeyError:
            return "retry"


async def get_courier() -> Courier:
    return Courier()
