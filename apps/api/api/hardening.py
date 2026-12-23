"""Proteção do processo em produção contra quem tem acesso limitado à máquina."""

import sys

from api.logger import event

_PR_SET_DUMPABLE = 4


def harden_process() -> bool:
    """Sem despejo de memória e sem depuração por outro processo do mesmo usuário (Linux).

    Não protege contra o administrador com `root`, que sempre pode ler a máquina.
    """
    if not sys.platform.startswith("linux"):
        return False
    import ctypes
    import resource

    try:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.prctl(_PR_SET_DUMPABLE, 0, 0, 0, 0) != 0:
            raise OSError(ctypes.get_errno(), "prctl")
    except (OSError, ValueError, AttributeError) as error:
        event("security.hardening_failed", error_type=type(error).__name__)
        return False
    return True
