"""Cópia pública reduzida dos horários do Circular Darcy Ribeiro."""

import asyncio
import html
import os
import re
import tempfile
from datetime import UTC, datetime
from pathlib import Path

import httpx
from pydantic import BaseModel

from api.modules.sync.service import Outcome

SOURCE = "https://prefeitura.unb.br/intracampus/"
PATH = Path(__file__).resolve().parents[3] / ".local/data/campus-transport.json"
MAX_BYTES = 2_000_000
PERIOD = re.compile(
    r"\s*((?:[01]\d|2[0-3]):[0-5]\d)\s*[–—-]\s*"
    r"((?:[01]\d|2[0-3]):[0-5]\d)\s*·\s*de hora em hora\.?\s*",
    re.IGNORECASE,
)
HEADINGS = re.compile(r"<h6(?:\s[^>]*)?>(.*?)</h6>", re.IGNORECASE | re.DOTALL)
TAG = re.compile(r"<[^>]+>")


class CampusTransport(BaseModel):
    checked_at: datetime
    daytime: str
    evening: str


def snapshot_path() -> Path:
    directory = os.environ.get("CAMPUS_TRANSPORT_DATA_DIR", "").strip()
    return Path(directory) / PATH.name if directory else PATH


def parse_transport(page: str, checked_at: datetime) -> CampusTransport:
    page = html.unescape(page)
    if "Circular Diurno" not in page or "Circular Noturno" not in page:
        raise ValueError("Rotas do circular indisponíveis.")
    ranges = [
        match.groups()
        for heading in HEADINGS.findall(page)
        if (match := PERIOD.fullmatch(TAG.sub("", heading)))
    ]
    if (
        len(ranges) != 2
        or not ranges[0][0] < ranges[0][1] <= ranges[1][0] < ranges[1][1]
    ):
        raise ValueError("Horários do circular não reconhecidos.")
    return CampusTransport(
        checked_at=checked_at,
        daytime="–".join(ranges[0]),
        evening="–".join(ranges[1]),
    )


def read_transport() -> CampusTransport | None:
    try:
        return CampusTransport.model_validate_json(snapshot_path().read_bytes())
    except OSError, ValueError:
        return None


async def sync_transport() -> Outcome:
    try:
        async with (
            asyncio.timeout(25),
            httpx.AsyncClient(timeout=15) as client,
            client.stream("GET", SOURCE) as response,
        ):
            response.raise_for_status()
            data = bytearray()
            async for chunk in response.aiter_bytes():
                if len(data) + len(chunk) > MAX_BYTES:
                    raise ValueError("Página acima do limite.")
                data.extend(chunk)
        snapshot = parse_transport(data.decode("utf-8"), datetime.now(UTC))
        path = snapshot_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
            tmp = Path(output.name)
        try:
            tmp.write_text(snapshot.model_dump_json(), encoding="utf-8")
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)
    except httpx.HTTPError, OSError, TimeoutError, ValueError:
        return Outcome(
            "failed",
            error="Horários do circular indisponíveis; última cópia preservada.",
        )
    return Outcome("success", records=2)
