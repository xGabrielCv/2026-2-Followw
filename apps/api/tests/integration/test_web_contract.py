"""O site lê a API por `schema.gen.ts`, gerado do OpenAPI por `bun run generate-api`."""

import re
from pathlib import Path

import pytest

GENERATED = Path(__file__).parents[3] / "web" / "src" / "queries" / "schema.gen.ts"
HOW = "rode `bun run generate-api` em apps/web com a API no ar"


@pytest.fixture(scope="module")
def generated() -> str:
    return GENERATED.read_text(encoding="utf-8")


def _typescript(generated: str) -> dict[str, dict[str, bool]]:
    """Cada tipo do arquivo com os campos e se o site os considera sempre presentes."""
    body = generated.split("export interface components {", 1)[1].split("\nexport ", 1)[
        0
    ]
    types: dict[str, dict[str, bool]] = {}
    for block in re.finditer(
        r"^ {8}(\w+): \{\n(.*?)^ {8}\};", body, re.MULTILINE | re.DOTALL
    ):
        types[block[1]] = {
            field[1]: field[2] != "?"
            for field in re.finditer(
                r'^ {12}"?([\w-]+)"?(\??):', block[2], re.MULTILINE
            )
        }
    return types


def test_o_site_conhece_todas_as_rotas_da_api(client, generated):
    paths = set(client.get("/openapi.json").json()["paths"])
    known = set(re.findall(r'^ {4}"(/[^"]*)": \{', generated, re.MULTILINE))
    assert known == paths, HOW


def test_os_tipos_do_site_sao_os_da_api(client, generated):
    types = _typescript(generated)
    schemas = client.get("/openapi.json").json()["components"]["schemas"]
    wrong = {}
    for name, schema in schemas.items():
        if not schema.get("properties"):
            continue
        # o gerador trata como sempre presente o campo obrigatório e o que tem valor padrão
        expected = {
            field: field in schema.get("required", ())
            or rule.get("default") is not None
            for field, rule in schema["properties"].items()
        }
        if types.get(name) != expected:
            found = types.get(name) or {}
            wrong[name] = sorted(
                field
                for field in expected.keys() | found.keys()
                if expected.get(field) != found.get(field)
            )
    assert wrong == {}, HOW
