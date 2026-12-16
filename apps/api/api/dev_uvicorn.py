"""Ambiente local: sobe o uvicorn e o reinicia quando o código muda.

O `--reload` do próprio uvicorn pede a saída com CTRL_C, que no Windows não chega a um processo
sem janela: ele avisava "Reloading..." e seguia servindo o código antigo. Aqui o processo é
derrubado de fato e outro sobe no lugar.
"""

import subprocess
import sys
from pathlib import Path

from watchfiles import PythonFilter, watch

WATCHED = ("api", str(Path("..", "..", "packages")))


def start(arguments: list[str]) -> subprocess.Popen:
    # Mesmo interpretador e lista de argumentos, sem shell.
    return subprocess.Popen(
        [sys.executable, "-m", "uvicorn", *arguments, *windows_arguments()]
    )


def windows_arguments() -> list[str]:
    """No Windows, o laço padrão (Proactor) fecha a porta quando um cliente desiste no meio da
    conexão (WinError 64): o processo seguia de pé sem responder nada."""
    if sys.platform != "win32":
        return []
    return ["--loop", "asyncio:SelectorEventLoop"]


def stop(server: subprocess.Popen) -> None:
    if server.poll() is not None:
        return
    if sys.platform == "win32":
        # o Python do venv é um lançador: é preciso derrubar a árvore
        subprocess.run(
            ["taskkill", "/T", "/F", "/PID", str(server.pid)],
            capture_output=True,
            check=False,
        )
    else:
        server.terminate()
    server.wait(timeout=15)


def main() -> None:
    arguments = sys.argv[1:]
    server = start(arguments)
    try:
        for changes in watch(*WATCHED, watch_filter=PythonFilter()):
            names = ", ".join(sorted({Path(path).name for _, path in changes}))
            print(f"Código mudou ({names}): reiniciando a API.", flush=True)
            stop(server)
            server = start(arguments)
    except KeyboardInterrupt:
        pass
    finally:
        stop(server)


if __name__ == "__main__":
    main()
