"""Confere, por dentro do servidor, se as proteções da implantação estão mesmo valendo."""

import sys
from datetime import datetime
from pathlib import Path

from api.core.config import settings

_PR_GET_DUMPABLE = 3


def _read(path: str) -> str | None:
    try:
        return Path(path).read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return None


def _item(label: str, ok: bool | None, detail: str) -> dict:
    state = "unknown" if ok is None else "ok" if ok else "warn"
    return {"label": label, "state": state, "detail": detail}


def _process() -> bool | None:
    if not sys.platform.startswith("linux"):
        return None
    import ctypes
    import resource

    libc = ctypes.CDLL(None, use_errno=True)
    return (
        libc.prctl(_PR_GET_DUMPABLE, 0, 0, 0, 0) == 0
        and resource.getrlimit(resource.RLIMIT_CORE)[0] == 0
    )


def _debugger(read) -> bool | None:
    scope = read("/proc/sys/kernel/yama/ptrace_scope")
    return None if scope is None else scope == "3"


def _lockdown(read) -> bool | None:
    mode = read("/sys/kernel/security/lockdown")
    if mode is not None:
        return "[confidentiality]" in mode
    # dentro do contêiner o arquivo não aparece; os parâmetros do kernel sim
    boot = read("/proc/cmdline")
    return None if boot is None else "lockdown=confidentiality" in boot.split()


def _swap(read) -> bool | None:
    limit = read("/sys/fs/cgroup/memory.swap.max")
    if limit == "0":
        return True
    memory = read("/proc/meminfo")
    if memory is None:
        return None
    return any(line.split()[:2] == ["SwapTotal:", "0"] for line in memory.splitlines())


def _brazil(enabled: bool, ranges: int, updated: datetime | None) -> dict:
    label = "Só endereços do Brasil"
    if not enabled:
        return _item(label, False, "Desligado. Ligue em Rede > Origem do acesso.")
    if not ranges:
        detail = (
            "A lista ainda não chegou: até chegar, só a rede interna e a lista de "
            "liberados entram."
        )
        return _item(label, False, detail)
    when = f", atualizada em {updated:%d/%m/%Y}" if updated else ""
    return _item(label, True, f"Ligado, com {ranges} faixas{when}.")


def report(
    brazil_only: bool, ranges: int, updated: datetime | None, read=_read
) -> list[dict]:
    """Cada linha é `ok`, `warn` ou `unknown` (não dá para saber deste sistema)."""
    return [
        _item(
            "Aplicativo em modo de produção",
            settings.environment == "production",
            f"Modo atual: {settings.environment}.",
        ),
        _item(
            "Memória deste processo fechada",
            _process(),
            "Sem despejo em disco e sem outro processo do mesmo usuário lendo.",
        ),
        _item(
            "Depurador bloqueado no sistema",
            _debugger(read),
            "Ninguém anexa a um processo, nem o root, sem reiniciar a máquina.",
        ),
        _item(
            "Kernel travado",
            _lockdown(read),
            "Fecha a leitura da memória do kernel e módulos sem assinatura.",
        ),
        _item(
            "Sem swap",
            _swap(read),
            "A memória com dados do aluno não vai para o disco.",
        ),
        _brazil(brazil_only, ranges, updated),
        _item(
            "Chave própria para o conteúdo",
            bool(settings.data_encryption_key),
            "O que os alunos publicam é cifrado com uma chave separada da sessão.",
        ),
        _item(
            "Limite de uso compartilhado",
            settings.rate_limit_backend == "postgres",
            "A contagem vale para todos os processos da API juntos.",
        ),
    ]
