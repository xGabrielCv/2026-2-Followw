"""Cliente do carteiro. A API só conhece o endereço dele e a senha de entrega."""

from pathlib import Path

import httpx

from api.core.config import settings


def _token() -> str:
    if settings.seat_courier_token:
        return settings.seat_courier_token
    file = Path(__file__).parents[5] / ".local" / "courier" / "token"
    return file.read_text(encoding="ascii").strip() if file.exists() else ""


class Courier:
    async def keys(self) -> dict[str, str] | None:
        try:
            async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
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
            async with httpx.AsyncClient(timeout=25, trust_env=False) as client:
                response = await client.post(
                    f"{settings.seat_courier_url}/deliver",
                    json={"ticket": ticket, "message": message, "ttl": ttl},
                    headers={"X-Courier-Token": _token()},
                )
                response.raise_for_status()
                return str(response.json()["status"])
        except httpx.HTTPError, ValueError, KeyError:
            return "retry"


def get_courier() -> Courier:
    return Courier()
