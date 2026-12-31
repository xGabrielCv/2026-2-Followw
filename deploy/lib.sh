#!/usr/bin/env bash
# Funções comuns de update.sh, rollback.sh e schedule.sh. Não é executado sozinho: `source deploy/lib.sh`.
# Tudo o que estes scripts escrevem fica em deploy/logs e deploy/status (ignorados pelo Git).

APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATUS_DIR="$APP_ROOT/deploy/status"
LOG_DIR="$APP_ROOT/deploy/logs"
MODE="${MODE:-tunnel}"
BRANCH="${BRANCH:-main}"
REMOTE="${REMOTE:-origin}"
# Onde moram as tabelas, as atualizações do banco e as políticas (o painel usa a mesma regra).
SCHEMA_FILES=(apps/api/api/db/updates.py apps/api/api/db/models.py apps/api/api/db/security.py
  apps/api/api/db/community_security.py ':(glob)apps/api/api/modules/*/models.py')

compose_files() {
  FILES=(-f deploy/compose.production.yml)
  [[ "$MODE" == "tunnel" ]] && FILES+=(-f deploy/compose.tunnel.yml)
  COMPOSE=(docker compose "${FILES[@]}" --env-file deploy/production.env)
}

now_utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# Limpa o texto para caber num JSON simples (sem aspas, barras nem caracteres de controle).
# O corte é em bytes: o iconv tira o pedaço de letra acentuada que sobrar no fim (e avisa com saída 1).
json_text() { printf '%s' "$1" | tr '\n\r\t' '   ' | tr -d '"\\[:cntrl:]' | cut -b1-300 | iconv -c -f UTF-8 -t UTF-8 || true; }

# write_status <estado> <mensagem> [de] [para]
# Estados: em_andamento, sucesso, falhou, voltou (revertido ao commit anterior).
# O arquivo é gravado inteiro e só então trocado, para quem lê (painel, monitor) nunca ver pela metade.
# O painel do admin só LÊ esta pasta (montada somente leitura na API): last-deploy.json (último
# resultado), history.jsonl (os últimos 50) e running-commit (o commit que está no ar de fato, que só
# muda em `sucesso` e `voltou`).
write_status() {
  local state="$1" message="$2" from="${3:-}" to="${4:-}"
  mkdir -p "$STATUS_DIR"
  local head subject finished line tmp
  head="$(git -C "$APP_ROOT" rev-parse HEAD 2>/dev/null || true)"
  subject="$(git -C "$APP_ROOT" log -1 --format=%s 2>/dev/null || true)"
  finished=""
  [[ "$state" == "em_andamento" ]] || finished="$(now_utc)"
  printf -v line '{"state":"%s","message":"%s","from":"%s","to":"%s","commit":"%s","subject":"%s","mode":"%s","branch":"%s","started_at":"%s","finished_at":"%s"}' \
    "$state" "$(json_text "$message")" "$from" "$to" "$head" "$(json_text "$subject")" "$MODE" "$BRANCH" \
    "${STARTED_AT:-$(now_utc)}" "$finished"
  tmp="$STATUS_DIR/.last-deploy.json.$$"
  printf '%s\n' "$line" > "$tmp"
  mv "$tmp" "$STATUS_DIR/last-deploy.json"
  if [[ "$state" != "em_andamento" ]]; then
    printf '%s\n' "$line" >> "$STATUS_DIR/history.jsonl"
    tail -n 50 "$STATUS_DIR/history.jsonl" > "$tmp" && mv "$tmp" "$STATUS_DIR/history.jsonl"
  fi
  if [[ "$state" == "sucesso" || "$state" == "voltou" ]] && [[ -n "$head" ]]; then
    printf '%s\n' "$head" > "$tmp" && mv "$tmp" "$STATUS_DIR/running-commit"
  fi
  # a pasta é lida pelo contêiner da API (usuário sem privilégios) em somente leitura
  chmod -R a+rX "$STATUS_DIR" 2>/dev/null || true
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
    if "${COMPOSE[@]}" ps --format '{{.Service}} {{.Health}}' api | grep -qx 'api healthy'; then
      return 0
    fi
    sleep 5
  done
  return 1
}

# Reconstrói e sobe o que está no disco agora.
# Encadeado com && de propósito: chamada dentro de `if`, o `set -e` não vale e uma etapa quebrada passaria.
build_and_up() {
  local pull_arg=(--pull)
  [[ "${1:-}" == "--no-pull" ]] && pull_arg=()
  "${COMPOSE[@]}" config --quiet &&
    "${COMPOSE[@]}" build "${pull_arg[@]}" &&
    "${COMPOSE[@]}" up -d --remove-orphans
}

preflight() {
  cd "$APP_ROOT"
  [[ "$MODE" == "tunnel" || "$MODE" == "direct" ]] || { echo "MODE inválido: use tunnel ou direct." >&2; exit 2; }
  [[ "$REMOTE" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "REMOTE inválido: $REMOTE" >&2; exit 2; }
  [[ "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ && "$BRANCH" != *".."* && "$BRANCH" != /* && "$BRANCH" != */ ]] || {
    echo "BRANCH inválido: $BRANCH" >&2; exit 2;
  }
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
