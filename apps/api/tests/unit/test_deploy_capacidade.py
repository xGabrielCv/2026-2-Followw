import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[4]
MAX_CONNECTIONS = 100
FOLGA_MANUTENCAO = 10


def _variaveis(caminho: str) -> dict[str, int]:
    texto = (RAIZ / caminho).read_text(encoding="utf-8")
    return {
        nome: int(valor)
        for nome, valor in re.findall(r"^([A-Z_]+)=(\d+)\s*$", texto, re.MULTILINE)
    }


def test_conexoes_no_pior_caso_cabem_no_postgres_com_folga_de_manutencao():
    env = _variaveis("deploy/production.env.example")
    por_worker = sum(
        env[nome]
        for nome in (
            "DB_POOL_SIZE",
            "DB_MAX_OVERFLOW",
            "SESSION_LOCK_POOL",
            "SESSION_LOCK_MAX_OVERFLOW",
        )
    )
    assert env["API_WORKERS"] * por_worker <= MAX_CONNECTIONS - FOLGA_MANUTENCAO


def test_compose_de_producao_repassa_os_pools_com_os_mesmos_padroes_do_exemplo():
    env = _variaveis("deploy/production.env.example")
    compose = (RAIZ / "deploy/compose.production.yml").read_text(encoding="utf-8")
    for nome in (
        "DB_POOL_SIZE",
        "DB_MAX_OVERFLOW",
        "SESSION_LOCK_POOL",
        "SESSION_LOCK_MAX_OVERFLOW",
    ):
        assert f"{nome}: ${{{nome}:-{env[nome]}}}" in compose, nome
