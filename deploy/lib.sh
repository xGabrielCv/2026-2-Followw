#!/usr/bin/env bash
# Funções comuns de update.sh, rollback.sh e schedule.sh. Não é executado sozinho: `source deploy/lib.sh`.
# Tudo o que estes scripts escrevem fica em deploy/logs e deploy/status (ignorados pelo Git).

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATUS_DIR="$APP_ROOT/deploy/status"
LOG_DIR="$APP_ROOT/deploy/logs"
MODE="${MODE:-tunnel}"
BRANCH="${BRANCH:-main}"
REMOTE="${REMOTE:-origin}"

compose_files() {
  FILES=(-f deploy/compose.production.yml)
  [[ "$MODE" == "tunnel" ]] && FILES+=(-f deploy/compose.tunnel.yml)
  COMPOSE=(docker compose "${FILES[@]}" --env-file deploy/production.env)
}

now_utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# Limpa o texto para caber num JSON simples (sem aspas, barras nem quebras de linha).
json_text() { printf '%s' "$1" | tr -d '"\\' | tr '\n\r\t' '   ' | cut -c1-300; }

# write_status <estado> <mensagem> [de] [para]
# Estados: em_andamento, sucesso, falhou, voltou (revertido ao commit anterior), nada_novo.
# O arquivo é gravado inteiro e só então trocado, para quem lê (painel, monitor) nunca ver pela metade.
write_status() {
  local state="$1" message="$2" from="${3:-}" to="${4:-}"
  mkdir -p "$STATUS_DIR"
  local tmp="$STATUS_DIR/.last-deploy.json.$$"
  printf '{"state":"%s","message":"%s","from":"%s","to":"%s","mode":"%s","branch":"%s","started_at":"%s","finished_at":"%s"}\n' \
    "$state" "$(json_text "$message")" "$from" "$to" "$MODE" "$BRANCH" \
    "${STARTED_AT:-$(now_utc)}" "$([[ "$state" == "em_andamento" ]] && echo "" || now_utc)" > "$tmp"
  mv "$tmp" "$STATUS_DIR/last-deploy.json"
}

# Só uma atualização por vez (o agendamento e você, por exemplo, não colidem).
take_lock() {
  mkdir -p "$STATUS_DIR"
  exec 9>"$STATUS_DIR/.update.lock"
  if ! flock -n 9; then
    echo "Já existe uma atualização em andamento; nada foi feito." >&2
    exit 75
  fi
}

# Espera a API ficar saudável (o serviço `migrate` roda sozinho a cada subida, antes dela).
wait_healthy() {
  local tries="${1:-60}"
  for _ in $(seq 1 "$tries"); do
    if [[ "$("${COMPOSE[@]}" ps --format '{{.Service}} {{.Health}}' api)" == *healthy* ]]; then
      return 0
    fi
    sleep 5
  done
  return 1
}

# Reconstrói e sobe o que está no disco agora.
# Encadeado com && de propósito: chamada dentro de `if`, o `set -e` não vale e uma etapa quebrada passaria.
build_and_up() {
  "${COMPOSE[@]}" config --quiet &&
    "${COMPOSE[@]}" build --pull &&
    "${COMPOSE[@]}" up -d --remove-orphans
}

preflight() {
  cd "$APP_ROOT"
  [[ -f deploy/production.env ]] || { echo "Falta deploy/production.env (rode deploy/gen-secrets.sh)." >&2; exit 1; }
  command -v docker >/dev/null || { echo "Docker não encontrado (rode deploy/bootstrap-vps.sh)." >&2; exit 1; }
  command -v flock >/dev/null || { echo "flock não encontrado (pacote util-linux)." >&2; exit 1; }
  # Arquivos versionados alterados à mão na VPS impediriam o `git` de avançar; melhor parar e avisar.
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "Há arquivos versionados alterados na VPS; não vou sobrescrevê-los:" >&2
    git status --short --untracked-files=no >&2
    exit 1
  fi
  compose_files
}
