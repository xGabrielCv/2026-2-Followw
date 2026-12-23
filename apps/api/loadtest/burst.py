"""Rajada: N conexões ao mesmo tempo na API de carga, contando quantas são atendidas.

    LOAD_CPUS=2 uv run --no-sync python loadtest/burst.py --connections 5000,10000

Banco sintético e UnB simulada, como em `run.py`. Cada conexão é nova e faz um pedido público.
"""

import argparse
import asyncio
import os
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

import psutil

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from loadtest import run

PATHS = ("/public/config/version", "/public/config")


async def one(path: str, timeout: float) -> tuple[str, float]:
    started = time.perf_counter()
    try:
        async with asyncio.timeout(timeout):
            reader, writer = await asyncio.open_connection("127.0.0.1", run.PORT)
            writer.write(
                f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n".encode()
            )
            status = (await reader.readline()).split()
            await reader.read()
            writer.close()
        outcome = status[1].decode() if len(status) > 1 else "sem resposta"
    except (OSError, TimeoutError) as error:
        outcome = type(error).__name__
    return outcome, time.perf_counter() - started


async def burst(connections: int, timeout: float) -> str:
    started = time.perf_counter()
    results = await asyncio.gather(
        *(one(PATHS[i % len(PATHS)], timeout) for i in range(connections))
    )
    total = time.perf_counter() - started
    outcomes: dict[str, int] = {}
    for outcome, _ in results:
        outcomes[outcome] = outcomes.get(outcome, 0) + 1
    times = sorted(t for outcome, t in results if outcome == "200") or [0.0]
    return (
        f"{connections} simultâneas: {outcomes} | p50 {times[len(times) // 2]:.2f}s"
        f" p95 {times[int(len(times) * 0.95)]:.2f}s máx {times[-1]:.2f}s | total {total:.1f}s"
    )


async def main(args) -> None:
    name = run.database_name()
    log = Path(tempfile.gettempdir()) / (name + ".origin")
    log.write_bytes(b"")
    Path(str(log) + ".sigaa").write_bytes(b"")
    run.create_database(name)
    server = None
    try:
        env = run.server_env(
            name, log, SimpleNamespace(pool=5, overflow=5, origin_latency=0.4)
        )
        run.prepare_schema(env)
        server = run.start_server(env, args.workers)
        await run.wait_ready(workers=args.workers)
        for connections in args.connections:
            await burst(len(PATHS), args.timeout)  # aquece o cache
            print(await burst(connections, args.timeout), flush=True)
            await asyncio.sleep(5)
    finally:
        if server:
            parent = psutil.Process(server.pid)
            for process in [*parent.children(recursive=True), parent]:
                process.kill()
        run.drop_database(name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--connections", default="1000,5000,10000")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--timeout", type=float, default=60)
    args = parser.parse_args()
    args.connections = [int(x) for x in args.connections.split(",")]
    os.environ.setdefault("LOAD_CPUS", "2")
    asyncio.run(main(args))
