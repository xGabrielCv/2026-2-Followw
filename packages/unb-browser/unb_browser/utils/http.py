"""Leitura de páginas e arquivos dos sites da UnB."""

from urllib.parse import urljoin, urlsplit

import httpx
from bs4 import BeautifulSoup

from ..exceptions import UnbParseError

_MAX_FILE_BYTES = 15 * 1024 * 1024
_MAX_REDIRECTS = 5


def _validate_unb_url(url: str) -> None:
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in {"http", "https"} or not (
        host == "unb.br" or host.endswith(".unb.br")
    ):
        raise UnbParseError("Endereço público da UnB fora do domínio esperado.")


async def _read_bounded(http: httpx.AsyncClient, url: str) -> tuple[bytes, str]:
    current = url
    for _ in range(_MAX_REDIRECTS + 1):
        _validate_unb_url(current)
        async with http.stream("GET", current, follow_redirects=False) as response:
            if response.is_redirect:
                location = response.headers.get("location")
                if not location:
                    raise UnbParseError("Redirecionamento sem destino no site da UnB.")
                current = urljoin(current, location)
                continue
            response.raise_for_status()
            chunks = bytearray()
            async for chunk in response.aiter_bytes():
                chunks.extend(chunk)
                if len(chunks) > _MAX_FILE_BYTES:
                    raise UnbParseError(
                        "Arquivo público da UnB excede o limite esperado."
                    )
            return bytes(chunks), response.encoding or "utf-8"
    raise UnbParseError("Site da UnB excedeu o limite de redirecionamentos.")


async def fetch_page(http: httpx.AsyncClient, url: str) -> BeautifulSoup:
    data, encoding = await _read_bounded(http, url)
    return BeautifulSoup(data.decode(encoding, errors="replace"), "lxml")


async def fetch_file(http: httpx.AsyncClient, url: str) -> bytes:
    data, _ = await _read_bounded(http, url)
    return data
