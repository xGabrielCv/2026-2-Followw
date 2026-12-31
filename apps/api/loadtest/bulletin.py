"""Boletim do PAS para o servidor de teste, que não lê o catálogo de quem o roda.

Médias e desvios são os publicados para o Subprograma 2023–2025; as notas de corte são inventadas.
"""

import json
from pathlib import Path

CYCLE = "2023–2025"
_STAGES = {
    "1": ((2.555, 2.677), (25.333, 14.686), (6.076, 2.816)),
    "2": ((3.851, 3.237), (29.275, 14.604), (6.877, 2.005)),
    "3": ((4.143, 2.078), (30.675, 13.752), (7.13, 1.789)),
}


def _stage(values) -> dict:
    parts = ("parte1_geral", "parte2", "redacao")
    return {
        part: {"media": mean, "desvio_padrao": deviation}
        for part, (mean, deviation) in zip(parts, values, strict=True)
    }


def write(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    catalog = {
        "schema_version": 1,
        "updated_at": "2026-05-01T12:00:00+00:00",
        "pas_cycles": [
            {
                "ciclo": CYCLE,
                "sistema": "Sistema Universal",
                "url": "https://www.cebraspe.org.br/pas-unb/publicacoes/",
                "fonte_origem": "cebraspe-oficial",
                "status": "ok",
                "observacao": "Boletim sintético.",
                "modalidades": [],
                "vagas_zeradas": [],
                "registros": [
                    {
                        "nome": "Engenharias – Eletrônica / Software",
                        "campus": "FCTE",
                        "grau": "Bacharelado",
                        "graus": ["Bacharelado"],
                        "turno": "Diurno",
                        "minimo": "40.100",
                        "maximo": "120.200",
                        "pagina": 1,
                        "ingressoConjunto": True,
                        "cotas": {
                            "universal": {
                                "minimo": "40.100",
                                "maximo": "120.200",
                                "observacao": None,
                            }
                        },
                    }
                ],
            }
        ],
        "vestibular_editions": [],
        "enem_editions": [],
        "subprogramas_pas": [{"ciclo": CYCLE, "periodo": "Subprograma 2023-2025"}],
        "pas_parameters": [
            {
                "ciclo": CYCLE,
                "fonte_parametros": "microdados-resultado-final",
                "linguagem_agrupada": True,
                "etapas": {
                    number: _stage(values) for number, values in _STAGES.items()
                },
            }
        ],
    }
    (folder / "catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False), encoding="utf-8"
    )
