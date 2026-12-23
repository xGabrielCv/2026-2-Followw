"""No Linux, o documento na memória não pode ser lido por outro processo do mesmo usuário."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[2]
SEGREDO = b"DOCUMENTO-SECRETO-DO-ALUNO"

# O leitor é o pai do processo lido: é o caso que o Linux permite mesmo com `ptrace_scope=1`.
ALVO = """
import sys
from api.hardening import harden_process
segredo = bytearray(b'DOCUMENTO-SECRETO-DO-ALUNO')
if len(sys.argv) > 1:
    assert harden_process()
print('pronto', flush=True)
sys.stdin.read()
"""


def _leu(pid: int) -> bool:
    try:
        with (
            open(f"/proc/{pid}/maps") as mapa,
            open(f"/proc/{pid}/mem", "rb", 0) as memoria,
        ):
            for linha in mapa:
                faixa, permissao = linha.split()[:2]
                if not permissao.startswith("rw"):
                    continue
                inicio, fim = (int(x, 16) for x in faixa.split("-"))
                try:
                    memoria.seek(inicio)
                    if SEGREDO in memoria.read(fim - inicio):
                        return True
                except OSError:
                    continue
    except PermissionError:
        return False
    return False


def _tentar(*argumentos: str) -> bool:
    filho = subprocess.Popen(
        [sys.executable, "-c", ALVO, *argumentos],
        cwd=API,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        # o log do aplicativo pode vir antes
        for linha in filho.stdout:
            if linha.strip() == "pronto":
                return _leu(filho.pid)
        raise AssertionError("o processo de teste não iniciou")
    finally:
        filho.communicate("")


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="proteção do Linux")
def test_memoria_do_processo_protegido_nao_pode_ser_lida() -> None:
    if not _tentar():
        pytest.skip("este sistema já impede a leitura, não há o que comparar")
    # como root a leitura continua possível: é o limite documentado
    if os.getuid() == 0:
        pytest.skip("o root lê qualquer processo sem a proteção do sistema")
    assert _tentar("proteger") is False
