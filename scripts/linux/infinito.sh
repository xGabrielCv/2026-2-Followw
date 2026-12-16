#!/usr/bin/env bash
# Modo 24/7: mantém o Followw no ar para sempre. Se algo cair, sobe tudo de novo (espera crescente de
# 5 s até 1 min), continuando do mesmo banco e dos mesmos dados. Só para com scripts/linux/stop.sh,
# com o botão "Parar o Followw" do painel ou com `systemctl stop followw`.
#
#   scripts/linux/infinito.sh --producao     # repassa as opções para o run.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME="${FOLLOWW_RUNTIME_DIR:-$ROOT/.local/runtime}"
STATE="$RUNTIME/supervisor.json"
# Só os testes trocam o comando supervisionado.
if [[ -n "${FOLLOWW_RUN_CMD:-}" ]]; then
    read -r -a RUN <<<"$FOLLOWW_RUN_CMD"
else
    RUN=(bash "$ROOT/scripts/linux/run.sh")
fi
mkdir -p "$RUNTIME"
rm -f "$RUNTIME/parar"

started_at="$(date -u +%FT%TZ)"
restarts=0
last_exit=null
last_restart=null
write_state() {
    printf '{"pid": %d, "mode": "infinito", "platform": "linux", "started_at": "%s", "restarts": %d, "last_exit_code": %s, "last_restart_at": %s}\n' \
        "$$" "$started_at" "$restarts" "$last_exit" "$last_restart" >"$STATE.tmp" && mv "$STATE.tmp" "$STATE"
}
child=''
finish() {
    trap - INT TERM
    date -u +%FT%TZ >"$RUNTIME/parar"
    [[ -n "$child" ]] && kill -TERM "$child" 2>/dev/null && wait "$child" 2>/dev/null
    rm -f "$STATE" "$RUNTIME/parar"
    echo '[infinito] parado por pedido.'
    exit 0
}
trap finish INT TERM

export FOLLOWW_RUN_MODE=infinito
write_state
delay=5
while true; do
    began=$SECONDS
    "${RUN[@]}" "$@" &
    child=$!
    while kill -0 "$child" 2>/dev/null; do
        [[ -f "$RUNTIME/parar" ]] && finish
        sleep 1
    done
    wait "$child"
    code=$?
    child=''
    [[ -f "$RUNTIME/parar" ]] && finish
    # Ficou de pé por mais de 10 min: a próxima queda volta a esperar pouco.
    ((SECONDS - began > 600)) && delay=5
    restarts=$((restarts + 1))
    last_exit=$code
    last_restart="\"$(date -u +%FT%TZ)\""
    write_state
    echo "[infinito] encerrou com código $code; subindo de novo em ${delay}s (reinício nº $restarts)."
    for _ in $(seq 1 "$delay"); do
        [[ -f "$RUNTIME/parar" ]] && finish
        sleep 1
    done
    delay=$((delay * 2 > 60 ? 60 : delay * 2))
done
