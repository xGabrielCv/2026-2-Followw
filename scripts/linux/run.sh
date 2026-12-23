#!/usr/bin/env bash
# Sobe o Followw no Linux (x86_64 ou ARM64, como a Ampere A1 da Oracle), sem Docker.
#
#   scripts/linux/run.sh              # desenvolvimento: front com recarga e API com --reload
#   scripts/linux/run.sh --producao   # VPS: front compilado e API com vários workers
#   scripts/linux/run.sh --offline    # a API não alcança nada fora da máquina
#   scripts/linux/run.sh --sem-atualizacao   # pula a conferência dos dados públicos na subida
#
# Fica em primeiro plano: Ctrl+C (ou scripts/linux/stop.sh) encerra front, API e banco juntos.
# Para rodar 24/7 com reinício automático, use scripts/linux/infinito.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOCAL="$ROOT/.local"
RUNTIME="$LOCAL/runtime"
API_DIR="$ROOT/apps/api"
WEB_DIR="$ROOT/apps/web"
PGDATA_DIR="$LOCAL/pgdata"
WEB_PORT="${WEB_PORT:-3000}"
API_PORT="${API_PORT:-8000}"
DB_PORT="${DB_PORT:-5432}"
API_WORKERS="${API_WORKERS:-2}"
MODE=dev
OFFLINE=0
SKIP_DATA_UPDATE=0

for arg in "$@"; do
    case "$arg" in
        --producao) MODE=producao ;;
        --offline) OFFLINE=1 ;;
        --sem-atualizacao) SKIP_DATA_UPDATE=1 ;;
        -h | --help) sed -n '2,10p' "$0"; exit 0 ;;
        *) echo "Opção desconhecida: $arg" >&2; exit 2 ;;
    esac
done

step() { printf '\n==> %s\n' "$1"; }
ok() { printf '    [ok] %s\n' "$1"; }
warn() { printf '    [!] %s\n' "$1"; }
fail() { printf '    [x] %s\n' "$1" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "$1 ausente. $2"; }
port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
wait_port() {
    local deadline=$((SECONDS + $2))
    while ((SECONDS < deadline)); do port_open "$1" && return 0; sleep 0.5; done
    fail "$3 não respondeu na porta $1 em $2 s."
}
random_secret() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }
random_hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

mkdir -p "$LOCAL" "$RUNTIME"
echo $$ >"$RUNTIME/run.pid"

# ------------------------------------------------------------------ ferramentas
step 'Ferramentas'
need uv 'Instale: curl -LsSf https://astral.sh/uv/install.sh | sh'
need bun 'Instale: curl -fsSL https://bun.sh/install | bash'
if [[ -n "${PG_BIN:-}" ]]; then
    :
elif command -v pg_config >/dev/null 2>&1; then
    PG_BIN="$(pg_config --bindir)"
else
    PG_BIN="$(ls -d /usr/lib/postgresql/*/bin /usr/pgsql-*/bin 2>/dev/null | sort -V | tail -n 1 || true)"
fi
[[ -x "${PG_BIN:-}/pg_ctl" ]] || fail 'PostgreSQL ausente. Ubuntu: sudo apt install postgresql; Oracle Linux: sudo dnf install postgresql-server (ou defina PG_BIN).'
ok "uv $(uv --version | cut -d' ' -f2) · bun $(bun --version) · PostgreSQL $("$PG_BIN/postgres" --version | awk '{print $NF}') · $(uname -m)"
if ((OFFLINE == 0)); then uv python install 3.14 --quiet; fi

# --------------------------------------------------------------- configuração
ENV_FILE="$API_DIR/.env"
add_env() { grep -q "^$1=.\+" "$ENV_FILE" 2>/dev/null || printf '# %s\n%s=%s\n' "$3" "$1" "$2" >>"$ENV_FILE"; }
if [[ ! -f "$ENV_FILE" ]]; then
    printf '# Gerado pelo scripts/linux/run.sh. Na VPS, veja apps/api/.env.example para produção.\nENVIRONMENT=development\n' >"$ENV_FILE"
    chmod 600 "$ENV_FILE"
    ok 'apps/api/.env criado'
fi
add_env JWT_SECRET_KEY "$(random_secret 32)" 'Segredo das sessões'
add_env DATA_ENCRYPTION_KEY "$(random_secret 32)" 'Chave que cifra o conteúdo da comunidade e os arquivos (guarde com cuidado)'
add_env APP_DB_PASSWORD "$(random_hex 24)" 'Senha do papel restrito da API no PostgreSQL'
add_env POSTGRES_PASSWORD "$(random_hex 24)" 'Senha da conta de manutenção do PostgreSQL local'
env_value() { grep -m1 "^$1=" "$ENV_FILE" | cut -d= -f2-; }
PG_PASSWORD="$(env_value POSTGRES_PASSWORD)"
export PGPASSWORD="$PG_PASSWORD"

# ------------------------------------------------------------ PostgreSQL local
step 'PostgreSQL'
if [[ ! -f "$PGDATA_DIR/PG_VERSION" ]]; then
    echo '    criando o cluster em .local/pgdata...'
    "$PG_BIN/initdb" -D "$PGDATA_DIR" -U postgres -A scram-sha-256 --pwfile=<(printf '%s\n' "$PG_PASSWORD") \
        -E UTF8 --locale-provider=builtin --builtin-locale=C.UTF-8 >/dev/null
fi
STARTED_DB=0
if ! port_open "$DB_PORT"; then
    "$PG_BIN/pg_ctl" -D "$PGDATA_DIR" -l "$LOCAL/postgres.log" -w \
        -o "-p $DB_PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories='$RUNTIME'" start >/dev/null ||
        fail "O PostgreSQL não subiu; veja .local/postgres.log"
    STARTED_DB=1
fi
psql_admin() { "$PG_BIN/psql" -h 127.0.0.1 -p "$DB_PORT" -U postgres "$@"; }
exists="$(psql_admin -tAc "SELECT 1 FROM pg_database WHERE datname='followw'" 2>/dev/null)" ||
    fail "A porta $DB_PORT está com outro PostgreSQL. Use DB_PORT=5433 ou pare o do sistema (sudo systemctl disable --now postgresql)."
[[ "$exists" == 1 ]] || "$PG_BIN/createdb" -h 127.0.0.1 -p "$DB_PORT" -U postgres followw
# Só na primeira vez: nas outras subidas a conferência custa uma consulta.
if [[ "$(psql_admin -d followw -tAc 'SHOW max_wal_size')" != 64MB ]]; then
    psql_admin -d followw -q -c "ALTER SYSTEM SET max_wal_size = '64MB'" -c "ALTER SYSTEM SET min_wal_size = '32MB'" -c 'SELECT pg_reload_conf()' >/dev/null
fi
ok "banco followw em 127.0.0.1:$DB_PORT"

# ------------------------------------------------------------- dependências
step 'Dependências'
sync_args=(sync --all-packages --locked --quiet)
[[ "$MODE" == producao ]] && sync_args+=(--no-dev)
((OFFLINE == 1)) && sync_args+=(--offline)
(cd "$ROOT" && uv "${sync_args[@]}")
if ((OFFLINE == 0)); then (cd "$WEB_DIR" && bun install --frozen-lockfile --silent); fi
ok 'Python (uv) e front (bun)'

MAINTENANCE_URL="postgresql+asyncpg://postgres:$PG_PASSWORD@127.0.0.1:$DB_PORT/followw"
export DATABASE_URL="$MAINTENANCE_URL" DATABASE_MAINTENANCE_URL="$MAINTENANCE_URL" JOB_QUEUE=local PYTHONUTF8=1

# ---------------------------------------------------------------------- dados
step 'Dados públicos'
DATA_DIR="$ROOT/packages/sigaa-client/data"
if ((OFFLINE == 0)) && { ((SKIP_DATA_UPDATE == 0)) || [[ ! -f "$DATA_DIR/units.csv" ]]; }; then
    (cd "$ROOT" && uv run --no-sync python scripts/bootstrap_data.py)
fi
# Tamburetei e Anuário do DPO não seguram a subida: o agendador da API confere os dois em segundo plano.
ok 'Tamburetei e Anuário do DPO: conferidos pelo agendador em segundo plano'
[[ -f "$DATA_DIR/units.csv" ]] || fail 'Catálogo ausente. Rode uma vez com internet.'
seed_hash="$(cat "$DATA_DIR"/*.csv "$API_DIR/api/db/models.py" "$API_DIR/api/db/security.py" \
    "$API_DIR/api/modules/support/models.py" "$API_DIR/api/modules/sync/models.py" \
    "$API_DIR/api/modules/logs/models.py" "$API_DIR/api/db/updates.py" | sha256sum | cut -d' ' -f1)"
if [[ "$(cat "$LOCAL/seed.sha256" 2>/dev/null)" != "$seed_hash" ]]; then
    (cd "$API_DIR" && uv run --no-sync --quiet db-init)
    printf '%s' "$seed_hash" >"$LOCAL/seed.sha256"
    ok 'tabelas e catálogo carregados'
else
    (cd "$API_DIR" && uv run --no-sync python -c 'import asyncio; from api.db.main import update_schema; asyncio.run(update_schema())')
    ok 'dados já carregados'
fi
PROFESSORS="$LOCAL/data/professors.csv"
if [[ -f "$PROFESSORS" ]]; then
    professors_hash="$(sha256sum "$PROFESSORS" | cut -d' ' -f1)"
    if [[ "$(cat "$LOCAL/professors.sha256" 2>/dev/null)" != "$professors_hash" ]]; then
        (cd "$API_DIR" && uv run --no-sync --quiet db-seed-professors "$PROFESSORS")
        printf '%s' "$professors_hash" >"$LOCAL/professors.sha256"
    fi
fi

# ------------------------------------------------------------- front compilado
if [[ "$MODE" == producao ]]; then
    step 'Front'
    build_id="$( (cd "$ROOT" && git rev-parse HEAD 2>/dev/null; git -C "$ROOT" status --porcelain -- apps/web 2>/dev/null) | sha256sum | cut -d' ' -f1)"
    if [[ ! -f "$WEB_DIR/.output/server/index.mjs" || "$(cat "$RUNTIME/web-build.sha" 2>/dev/null)" != "$build_id" ]]; then
        (cd "$WEB_DIR" && bun run build >"$LOCAL/web-build.log" 2>&1) || fail 'O build do front falhou; veja .local/web-build.log'
        printf '%s' "$build_id" >"$RUNTIME/web-build.sha"
    fi
    ok 'front compilado'
fi

# ------------------------------------------------------------------ servidores
for port in "$API_PORT" "$WEB_PORT"; do port_open "$port" && fail "A porta $port já está em uso."; done
export DATABASE_URL="postgresql+asyncpg://followw_app:$(env_value APP_DB_PASSWORD)@127.0.0.1:$DB_PORT/followw"
export PUBLIC_URL="${PUBLIC_URL:-http://127.0.0.1:$API_PORT}" API_PORT DEMO_DATA=0 CLOUDBEAVER_ENABLED=false
export FOLLOWW_RUN_MODE="${FOLLOWW_RUN_MODE:-normal}"
if ((OFFLINE == 1)); then
    export SYNC_SCHEDULER_ENABLED=false HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost
    warn 'modo offline: agendador desligado e sem acesso ao SIGAA'
else
    unset SYNC_SCHEDULER_ENABLED
fi

API_PID=''
WEB_PID=''
cleanup() {
    trap - EXIT INT TERM
    step 'Encerrando'
    for pid in "$WEB_PID" "$API_PID"; do
        [[ -n "$pid" ]] && kill -TERM -- "-$pid" 2>/dev/null || true
    done
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        alive=0
        for pid in "$WEB_PID" "$API_PID"; do [[ -n "$pid" ]] && kill -0 -- "-$pid" 2>/dev/null && alive=1; done
        ((alive == 0)) && break
        sleep 0.5
    done
    for pid in "$WEB_PID" "$API_PID"; do
        [[ -n "$pid" ]] && kill -KILL -- "-$pid" 2>/dev/null || true
    done
    if ((STARTED_DB == 1)); then "$PG_BIN/pg_ctl" -D "$PGDATA_DIR" stop -m fast >/dev/null 2>&1 || true; fi
    rm -f "$RUNTIME/run.pid"
    ok 'front, API e banco parados'
}
trap cleanup EXIT
trap 'exit 0' INT TERM

step 'Subindo a API e o front'
if [[ "$MODE" == producao ]]; then
    api_args=(--workers "$API_WORKERS" --proxy-headers --timeout-graceful-shutdown 20 --no-server-header --backlog 8192)
else
    api_args=(--reload --reload-dir api --reload-dir ../../packages)
fi
(cd "$API_DIR" && exec setsid uv run --no-sync uvicorn api.main:app --host 127.0.0.1 --port "$API_PORT" \
    --timeout-keep-alive 65 --no-access-log "${api_args[@]}" >"$LOCAL/api.out.log" 2>"$LOCAL/api.err.log") &
API_PID=$!

if [[ "$MODE" == producao ]]; then
    runner="$(command -v node || command -v bun)"
    (cd "$WEB_DIR" && HOST=127.0.0.1 PORT="$WEB_PORT" NITRO_HOST=127.0.0.1 NITRO_PORT="$WEB_PORT" \
        API_INTERNAL_URL="http://127.0.0.1:$API_PORT" NODE_ENV=production \
        exec setsid "$runner" .output/server/index.mjs >"$LOCAL/web.out.log" 2>"$LOCAL/web.err.log") &
else
    (cd "$WEB_DIR" && exec setsid bun run dev --host 127.0.0.1 --port "$WEB_PORT" --strictPort \
        >"$LOCAL/web.out.log" 2>"$LOCAL/web.err.log") &
fi
WEB_PID=$!
# API e front sobem juntos; cada um é conferido depois.
wait_port "$API_PORT" 120 'A API'
ok "API em http://127.0.0.1:$API_PORT"
wait_port "$WEB_PORT" 180 'O front'
printf '\n    Followw em http://localhost:%s (modo %s). Ctrl+C ou scripts/linux/stop.sh para parar.\n' "$WEB_PORT" "$MODE"
[[ "$MODE" == producao ]] && printf '    Na VPS, o Caddy (deploy/) publica as portas %s e %s com HTTPS.\n' "$WEB_PORT" "$API_PORT"

# Se a API ou o front cair, o script termina (e o supervisor 24/7, se houver, sobe tudo de novo).
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
    [[ -f "$RUNTIME/parar" ]] && exit 0
    sleep 1
done
warn 'a API ou o front encerrou'
exit 1
