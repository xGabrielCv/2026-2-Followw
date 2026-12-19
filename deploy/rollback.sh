#!/usr/bin/env bash
# Volta o Followw ao commit que estava no ar antes da última atualização (ou a um commit à sua escolha).
#   bash deploy/rollback.sh              # volta ao commit anterior registrado pelo update.sh
#   bash deploy/rollback.sh <commit>     # volta a um commit específico
# Não desfaz migrações de banco: se a atualização trouxe uma, avalie restaurar o backup (restore.sh).
# Depois da volta, o próximo `update.sh` avançaria de novo para o GitHub; para ficar parado no commit
# antigo, desligue o agendamento (schedule.sh off) até corrigir o código no GitHub.
set -euo pipefail
# shellcheck source=deploy/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

preflight
take_lock
mkdir -p "$LOG_DIR"
CURRENT="$(git rev-parse HEAD)"
TARGET="${1:-}"
if [[ -z "$TARGET" ]]; then
  [[ -s "$STATUS_DIR/previous-commit" ]] || { echo "Não há commit anterior registrado; informe um." >&2; exit 1; }
  TARGET="$(cat "$STATUS_DIR/previous-commit")"
fi
git cat-file -e "$TARGET^{commit}" 2>/dev/null || { echo "Commit desconhecido: $TARGET" >&2; exit 1; }
TARGET="$(git rev-parse "$TARGET^{commit}")"
[[ "$TARGET" != "$CURRENT" ]] || { echo "Já está em ${CURRENT:0:8}."; exit 0; }

echo "Voltar de ${CURRENT:0:8} para ${TARGET:0:8}:"
git log --oneline "$TARGET..$CURRENT" | head -n 15
read -r -p "Digite VOLTAR para continuar: " answer
[[ "$answer" == "VOLTAR" ]] || { echo "Cancelado."; exit 1; }

LOG="$LOG_DIR/rollback-$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee -a "$LOG") 2>&1
STARTED_AT="$(now_utc)"
write_status em_andamento "Voltando" "${CURRENT:0:8}" "${TARGET:0:8}"
git reset --hard "$TARGET" >/dev/null
if build_and_up --no-pull && wait_healthy 60; then
  echo "$CURRENT" > "$STATUS_DIR/previous-commit"
  write_status voltou "Voltou manualmente" "${CURRENT:0:8}" "${TARGET:0:8}"
  "${COMPOSE[@]}" ps
  echo "Pronto: no ar em ${TARGET:0:8}."
else
  write_status falhou "A volta falhou; intervenção manual" "${CURRENT:0:8}" "${TARGET:0:8}"
  echo "A volta falhou. Veja: ${COMPOSE[*]} logs --tail=100 api" >&2
  exit 1
fi
