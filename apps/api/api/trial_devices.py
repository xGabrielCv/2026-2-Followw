"""Aparelhos que aceitaram receber avisos de teste deste computador (só em desenvolvimento).

Fica apenas na memória do processo: nada vai para o banco, nem sobrevive a um reinício. Guarda só
o envelope lacrado, que a API não abre.
"""

import asyncio
import time

LIFETIME = 24 * 3600
LIMIT = 20
_devices: dict[str, float] = {}
_tasks: set[asyncio.Task] = set()


def _alive() -> list[str]:
    now = time.time()
    for ticket in [t for t, until in _devices.items() if until <= now]:
        del _devices[ticket]
    return list(_devices)


def add(ticket: str) -> int:
    _alive()
    _devices.pop(ticket, None)
    while len(_devices) >= LIMIT:
        del _devices[next(iter(_devices))]
    _devices[ticket] = time.time() + LIFETIME
    return len(_devices)


def remove(ticket: str) -> None:
    _devices.pop(ticket, None)


def count() -> int:
    return len(_alive())


def clear() -> None:
    _devices.clear()


MAX_PENDING_TASKS = 64


def later(delay: float, send) -> bool:
    """Agenda um envio para dar tempo de fechar o navegador do aparelho."""
    if len(_tasks) >= MAX_PENDING_TASKS:
        return False

    async def run() -> None:
        try:
            await asyncio.sleep(delay)
            await send()
        except Exception:  # noqa: BLE001 — envio de teste não pode deixar exceção solta
            return

    task = asyncio.create_task(run())
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
    return True


async def notify(courier, message: dict[str, str]) -> dict[str, int]:
    tickets = _alive()
    results = await asyncio.gather(
        *(courier.deliver(ticket, message, ttl=600) for ticket in tickets)
    )
    for ticket, result in zip(tickets, results, strict=True):
        if result == "gone":
            remove(ticket)
    return {"devices": len(tickets), "sent": sum(r == "sent" for r in results)}
