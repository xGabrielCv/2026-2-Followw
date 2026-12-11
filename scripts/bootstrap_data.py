"""Importa o catálogo público original para uma instância nova; os CSVs ficam só nesta máquina."""

import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "packages" / "sigaa-client" / "data"
REVISION = "7219b37aefb6e46b1c4d363f382528f53d241837"
CATALOG_REVISION = "b15eb1720d3208dc940beb99d24aac982ddf7f50"
BASE = f"https://raw.githubusercontent.com/unb-mds/2026-2-Followw/{REVISION}/packages/sigaa-client/data"
CATALOG_BASE = f"https://raw.githubusercontent.com/unb-mds/2026-2-Followw/{CATALOG_REVISION}/packages/sigaa-client/data"
# Hashes do catálogo público nessas revisões; nenhum dado de uma instância é exportado.
CHECKSUMS: dict[str, str] = {
    "units.csv": "25b83c361a451eed1fa027ae5504858e61703215b1a248f13b8c13708a56bbba",
    "courses.csv": "f9b283f4447c5043502086c5368bbcf826628b7bee35f71b0a5e793fc5009cab",
    "curricula.csv": "60700341b2d2af85bdf53404d7a4e22e2e9fcaf5cb59a3b7560c2610d1e2de74",
    "curriculum_components.csv": "e44a1a34a743c457a6fcc6a07e4793a7ce49b1e0a21e0567f2edd4e0753b26d6",
    "subjects.csv": "ec1c081daa136ef60697360b5aa4e6b87fe2bbb3a78c50166d14dcc2d809778c",
    "classrooms.csv": "1c91ab572290fbe90776cf08a62294a065a12795877f71d9a169197d20063ffd",
}


def bootstrap(destination: Path = DATA) -> None:
    missing = [name for name in CHECKSUMS if not (destination / name).exists()]
    if not missing:
        return
    with TemporaryDirectory() as folder, httpx.Client(timeout=60) as client:
        temporary = Path(folder)
        for name in missing:
            origin = BASE if name == "classrooms.csv" else CATALOG_BASE
            response = client.get(f"{origin}/{name}")
            response.raise_for_status()
            content = response.content
            if hashlib.sha256(content).hexdigest() != CHECKSUMS[name]:
                raise ValueError(f"Catálogo com integridade inválida: {name}")
            (temporary / name).write_bytes(content)
        destination.mkdir(parents=True, exist_ok=True)
        for name in missing:
            (destination / name).write_bytes((temporary / name).read_bytes())
            print(f"Catálogo público importado: {name}", flush=True)


if __name__ == "__main__":
    bootstrap()
