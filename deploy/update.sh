#!/usr/bin/env bash
# Atualiza o Followw na VPS a partir do GitHub: baixa o código novo, reconstrói, sobe e confere.
# Se a API não ficar saudável, volta sozinho ao commit anterior.
#
#   bash deploy/update.sh               # atualiza e sobe
#   bash deploy/update.sh --check       # só mostra o que mudaria; não mexe em nada
#   bash deploy/update.sh --if-changed  # não faz nada se não houver commit novo (usado pelo agendamento)
#
# Variáveis opcionais:
#   MODE=tunnel|direct            tunnel (padrão) usa o Cloudflare Tunnel; direct abre 80/443 na VPS
#   BRANCH=main REMOTE=origin     de onde vem o código
#   BACKUP_PASSPHRASE_FILE=...    se definida, faz um backup cifrado do banco antes de atualizar
#   KEEP_BACKUP_DAYS=30           backups mais velhos que isso, em deploy/backups, são apagados
set -euo pipefail
# shellcheck source=deploy/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

ONLY_CHECK=0; IF_CHANGED=0
for arg in "$@"; do
  case "$arg" in
    --check) ONLY_CHECK=1 ;;
    --if-changed) IF_CHANGED=1 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Opção desconhecida: $arg" >&2; exit 2 ;;
  esac
done

preflight
take_lock
mkdir -p "$LOG_DIR" "$STATUS_DIR"
STARTED_AT="$(now_utc)"

git fetch --quiet "$REMOTE" "$BRANCH"
PREVIOUS="$(git rev-parse HEAD)"
TARGET="$(git rev-parse "$REMOTE/$BRANCH")"

# Só avança em linha reta: se a VPS tiver commits que o GitHub não tem, algo está errado.
if ! git merge-base --is-ancestor "$PREVIOUS" "$TARGET"; then
  write_status falhou "A VPS tem commits fora de $REMOTE/$BRANCH; nada foi feito." "${PREVIOUS:0:8}" "${TARGET:0:8}"
  echo "A VPS divergiu de $REMOTE/$BRANCH; resolva à mão (git log $REMOTE/$BRANCH..HEAD)." >&2
  exit 1
fi

# O agendamento não repete à noite um commit que já falhou (cada tentativa derrubaria o site por minutos).
if [[ $IF_CHANGED -eq 1 && -s "$STATUS_DIR/failed-commit" && "$(cat "$STATUS_DIR/failed-commit")" == "$TARGET" ]]; then
  echo "O commit ${TARGET:0:8} já falhou numa tentativa anterior; pulando. Corrija no GitHub ou rode update.sh à mão."
  exit 0
fi

if [[ "$PREVIOUS" == "$TARGET" ]]; then
  echo "Nada novo em $REMOTE/$BRANCH (${PREVIOUS:0:8})."
  if [[ $IF_CHANGED -eq 1 || $ONLY_CHECK -eq 1 ]]; then
    exit 0
  fi
fi

if [[ $ONLY_CHECK -eq 1 ]]; then
  echo "Mudaria de ${PREVIOUS:0:8} para ${TARGET:0:8}:"
  git log --oneline "$PREVIOUS..$TARGET"
  echo; echo "Arquivos:"; git diff --stat "$PREVIOUS" "$TARGET" | tail -n 25
  if ! git diff --quiet "$PREVIOUS" "$TARGET" -- "${SCHEMA_FILES[@]}"; then
    echo; echo "ATENÇÃO: esta atualização mexe no esquema do banco, e isso não é desfeito numa volta. Tenha um backup."
  fi
  exit 0
fi

LOG="$LOG_DIR/update-$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee -a "$LOG") 2>&1
echo "== Atualização $(now_utc): ${PREVIOUS:0:8} -> ${TARGET:0:8} (modo $MODE) =="
write_status em_andamento "Atualizando" "${PREVIOUS:0:8}" "${TARGET:0:8}"

# Para o rollback.sh: o commit que estava no ar antes desta atualização. Subir de novo o mesmo commit não
# conta (o rollback ficaria sem para onde voltar), e uma atualização que falha devolve o registro anterior.
ROLLBACK_BEFORE="$(cat "$STATUS_DIR/previous-commit" 2>/dev/null || true)"
[[ "$PREVIOUS" == "$TARGET" ]] || echo "$PREVIOUS" > "$STATUS_DIR/previous-commit"

revert() {
  local reason="$1"
  echo "!! $reason. Voltando para ${PREVIOUS:0:8}." >&2
  echo "$TARGET" > "$STATUS_DIR/failed-commit"
  git reset --hard "$PREVIOUS" >/dev/null
  if [[ -n "$ROLLBACK_BEFORE" ]]; then
    echo "$ROLLBACK_BEFORE" > "$STATUS_DIR/previous-commit"
  else
    rm -f "$STATUS_DIR/previous-commit"
  fi
  if build_and_up --no-pull && wait_healthy 60; then
    write_status voltou "$reason; voltou ao commit anterior" "${TARGET:0:8}" "${PREVIOUS:0:8}"
    echo "Voltou ao commit anterior e a API está saudável. Migrações de banco não são desfeitas:" >&2
    echo "se esta atualização trouxe uma, avalie restaurar o backup (deploy/restore.sh)." >&2
  else
    write_status falhou "$reason; a volta também falhou, intervenção manual" "${TARGET:0:8}" "${PREVIOUS:0:8}"
    echo "A volta também falhou. Veja: ${COMPOSE[*]} logs --tail=100 api" >&2
  fi
  exit 1
}

# Backup antes de mexer, se a frase estiver configurada. Falhou, para: sem rede de segurança, sem atualização.
if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  echo "Backup cifrado antes da atualização..."
  mkdir -p "$APP_ROOT/deploy/backups"
  bash "$APP_ROOT/deploy/backup.sh" "$APP_ROOT/deploy/backups" || {
    write_status falhou "Backup anterior falhou; nada foi atualizado" "${PREVIOUS:0:8}" "${TARGET:0:8}"
    echo "O backup falhou; não vou atualizar sem ele." >&2
    exit 1
  }
  keep_days="${KEEP_BACKUP_DAYS:-30}"
  [[ "$keep_days" =~ ^[0-9]+$ ]] || { echo "KEEP_BACKUP_DAYS inválido: $keep_days" >&2; exit 2; }
  find "$APP_ROOT/deploy/backups" -maxdepth 1 -type f \( -name 'followw-*' -o -name 'materials-*' -o -name 'SHA256SUMS-*' \) \
    -mtime "+$keep_days" -delete
  now_utc > "$STATUS_DIR/last-backup" && chmod a+r "$STATUS_DIR/last-backup" 2>/dev/null || true
else
  echo "Aviso: BACKUP_PASSPHRASE_FILE não definida; atualizando sem backup antes."
fi

git merge --ff-only "$TARGET" >/dev/null
if ! build_and_up; then revert "A construção ou a subida falhou"; fi
if ! wait_healthy 60; then
  "${COMPOSE[@]}" logs --tail=60 api || true
  revert "A API não ficou saudável em 5 minutos"
fi

"${COMPOSE[@]}" ps
docker image prune -f >/dev/null
# guarda só os 20 últimos registros
ls -1t "$LOG_DIR"/update-*.log 2>/dev/null | tail -n +21 | xargs -r rm -f
rm -f "$STATUS_DIR/failed-commit"
write_status sucesso "No ar" "${PREVIOUS:0:8}" "${TARGET:0:8}"
echo "Pronto: no ar em ${TARGET:0:8}."
