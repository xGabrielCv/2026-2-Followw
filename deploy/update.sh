#!/usr/bin/env bash
# Atualiza e sobe o Followw na VPS (modo túnel por padrão; MODE=direct para HTTPS direto).
set -euo pipefail
cd "$(dirname "$0")/.."
MODE="${MODE:-tunnel}"
FILES=(-f deploy/compose.production.yml)
[[ "$MODE" == "tunnel" ]] && FILES+=(-f deploy/compose.tunnel.yml)
COMPOSE=(docker compose "${FILES[@]}" --env-file deploy/production.env)

[[ -f deploy/production.env ]] || { echo "Falta deploy/production.env (rode deploy/gen-secrets.sh)." >&2; exit 1; }
git pull --ff-only
"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" build --pull
"${COMPOSE[@]}" up -d --remove-orphans
# `migrate` roda sozinho a cada subida; espera a API ficar saudável
for _ in $(seq 1 60); do
  if [[ "$("${COMPOSE[@]}" ps --format '{{.Service}} {{.Health}}' api)" == *healthy* ]]; then
    echo "API saudável."; "${COMPOSE[@]}" ps; exit 0
  fi
  sleep 5
done
echo "A API não ficou saudável em 5 minutos. Veja: ${COMPOSE[*]} logs --tail=100 api" >&2
exit 1
