"""Nada do que um servidor de teste faz chega à instalação de quem o roda.

A API guarda estado fora do banco (resultado dos links, novidades, boletins) e mexe na máquina
(Tailscale, abrir junto com o Windows, script de parada). Nos testes tudo isso vai para uma pasta
própria ou não acontece: um clique no painel do servidor descartável não pode mudar o app real.
"""

import os
import sys
from pathlib import Path

FOLDERS = (
    "STATE_DIR",
    "MATERIALS_DIR",
    "CAMPUS_TRANSPORT_DATA_DIR",
    "CEBRASPE_DATA_DIR",
    "DPO_DATA_DIR",
    "TAMBURETEI_DATA_DIR",
    "FOLLOWW_RUNTIME_DIR",
    # pasta Inicializar do Windows: é por ela que o app abre junto com o computador
    "APPDATA",
)


def folders(base: Path) -> dict[str, str]:
    """As variáveis entram antes de importar a API: parte dos caminhos é lida no import."""
    return {name: str(base / name.lower()) for name in FOLDERS}


def isolate_machine(base: Path) -> None:
    """Depois de importar a API: o que não é pasta, e sim comando na máquina."""
    from api import remote_access, runtime_mode
    from api.modules.sync import sources
    from api.modules.sync.service import Outcome

    if os.environ.get("ENVIRONMENT") != "testing":
        raise RuntimeError("Só o servidor de teste perde o acesso à máquina.")
    base.mkdir(parents=True, exist_ok=True)
    remote_access.STATE = base / "conexao.json"
    remote_access._binary = lambda: None  # sem Tailscale: nada é publicado
    runtime_mode._stop_command = lambda: [sys.executable, "-c", ""]

    async def no_script(_script, _timeout, label, *_rest):
        return Outcome("skipped", error=f"{label}: sem coleta no servidor de teste.")

    # os scripts rodam em outro processo, fora da guarda de rede do servidor de teste
    sources._run_script = no_script
