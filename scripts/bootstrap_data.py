"""Importa o catálogo público original para uma instância nova; os CSVs ficam só nesta máquina."""

import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "packages" / "sigaa-client" / "data"
REVISION = "7219b37aefb6e46b1c4d363f382528f53d241837"
CATALOG_REVISION = "ecafa762e14cb6c22f21d74b0207b417370d6c0c"
BASE = f"https://raw.githubusercontent.com/unb-mds/2026-2-Followw/{REVISION}/packages/sigaa-client/data"
CATALOG_BASE = f"https://raw.githubusercontent.com/unb-mds/2026-2-Followw/{CATALOG_REVISION}/packages/sigaa-client/data"
# Hashes do catálogo público nessas revisões; nenhum dado de uma instância é exportado.
CHECKSUMS: dict[str, str] = {
    "units.csv": "25b83c361a451eed1fa027ae5504858e61703215b1a248f13b8c13708a56bbba",
    "courses.csv": "f9b283f4447c5043502086c5368bbcf826628b7bee35f71b0a5e793fc5009cab",
    "curricula.csv": "1805e9cc7ebab1d92e28b700d15e927d50ad7668607ac607d22d9aa231e120ce",
    "curriculum_components.csv": "3374f4af08be46110a51855841a6156120553514eddb3863a2b4393790ea0314",
    "subjects.csv": "eded3b4a7379d04b1a0b598db86b79dbe35b4f03701f149e0ea08edefa59c8e9",
    "curriculum_equivalences.csv": "9dd76eb55b1dcb75ae054acc22f32abd331a0a3ef7eac3e1df54d43190fa75c3",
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
