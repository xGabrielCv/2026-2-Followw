#!/usr/bin/env bash
# Para o Followw por completo no Linux: supervisor 24/7, front, API e o PostgreSQL local.
# O arquivo .local/runtime/parar avisa o supervisor para não subir tudo de novo.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME="$ROOT/.local/runtime"
PGDATA_DIR="$ROOT/.local/pgdata"
mkdir -p "$RUNTIME"
date -u +%FT%TZ >"$RUNTIME/parar"

pid_of() { sed -n "s/.*\"pid\": *\([0-9]\+\).*/\1/p" "$1" 2>/dev/null | head -n 1; }
wait_gone() { for _ in $(seq 1 "$2"); do kill -0 "$1" 2>/dev/null || return 0; sleep 1; done; return 1; }

supervisor="$(pid_of "$RUNTIME/supervisor.json")"
if [[ -n "$supervisor" ]] && kill -0 "$supervisor" 2>/dev/null; then
    kill -TERM "$supervisor" 2>/dev/null
    wait_gone "$supervisor" 60 || kill -KILL "$supervisor" 2>/dev/null
fi
run_pid="$(cat "$RUNTIME/run.pid" 2>/dev/null || true)"
if [[ -n "$run_pid" ]] && kill -0 "$run_pid" 2>/dev/null; then
    kill -TERM "$run_pid" 2>/dev/null
    wait_gone "$run_pid" 40 || kill -KILL "$run_pid" 2>/dev/null
fi
# O que sobrar deste projeto (API, front, coletores).
pkill -TERM -f "uvicorn api.main:app --host 127.0.0.1 --port ${API_PORT:-8000}" 2>/dev/null || true
pkill -TERM -f "\.output/server/index\.mjs" 2>/dev/null || true
pkill -TERM -f "vite.*--port ${WEB_PORT:-3000}" 2>/dev/null || true
pkill -TERM -f "scripts/update_data\.py" 2>/dev/null || true
if [[ -f "$PGDATA_DIR/postmaster.pid" ]]; then
    PG_BIN="${PG_BIN:-$(command -v pg_config >/dev/null 2>&1 && pg_config --bindir || ls -d /usr/lib/postgresql/*/bin /usr/pgsql-*/bin 2>/dev/null | sort -V | tail -n 1)}"
    "$PG_BIN/pg_ctl" -D "$PGDATA_DIR" stop -m fast >/dev/null 2>&1 || true
fi
rm -f "$RUNTIME/supervisor.json" "$RUNTIME/run.pid" "$RUNTIME/parar"
echo 'Followw parado. Para subir de novo: scripts/linux/run.sh ou scripts/linux/infinito.sh'
