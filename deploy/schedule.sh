#!/usr/bin/env bash
# Agenda a atualização da VPS (usa o systemd; precisa de sudo). O horário é o de Brasília.
#   sudo bash deploy/schedule.sh daily 00:00            # todo dia à meia-noite (só faz algo se houver commit novo)
#   sudo bash deploy/schedule.sh once "2026-12-21 00:00" # uma vez só, na data e hora dadas
#   sudo bash deploy/schedule.sh off                     # desliga todos os agendamentos
#        bash deploy/schedule.sh status                  # mostra o que está agendado e o último resultado
# Variáveis opcionais, gravadas no agendamento: MODE, BRANCH, BACKUP_PASSPHRASE_FILE, KEEP_BACKUP_DAYS.
set -euo pipefail
APP_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TZ_NAME="${SCHEDULE_TZ:-America/Sao_Paulo}"
RUN_USER="${RUN_AS:-$(stat -c %U "$APP_ROOT")}"
cmd="${1:-status}"

json_esc() { printf '%s' "$1" | tr '\n\r\t' '   ' | tr -d '"\\[:cntrl:]' | cut -c1-120; }

validate_env_vars() {
  local val
  for name in MODE BRANCH REMOTE BACKUP_PASSPHRASE_FILE KEEP_BACKUP_DAYS; do
    val="${!name:-}"
    [[ -z "$val" ]] && continue
    [[ "$val" != *$'\n'* && "$val" != *$'\r'* && "$val" != *'"'* && "$val" != *'\'* ]] || {
      echo "Valor inválido para $name (contém quebra de linha, aspas ou barra invertida)." >&2
      exit 2
    }
  done
  [[ -z "${MODE:-}" || "$MODE" == "tunnel" || "$MODE" == "direct" ]] || { echo "MODE inválido." >&2; exit 2; }
  [[ -z "${KEEP_BACKUP_DAYS:-}" || "$KEEP_BACKUP_DAYS" =~ ^[0-9]+$ ]] || { echo "KEEP_BACKUP_DAYS inválido." >&2; exit 2; }
  [[ -z "${REMOTE:-}" || "$REMOTE" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "REMOTE inválido." >&2; exit 2; }
  [[ -z "${BRANCH:-}" || ( "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ && "$BRANCH" != *".."* ) ]] || { echo "BRANCH inválido." >&2; exit 2; }
}

env_lines() {
  for name in MODE BRANCH REMOTE BACKUP_PASSPHRASE_FILE KEEP_BACKUP_DAYS; do
    [[ -n "${!name:-}" ]] && printf 'Environment="%s=%s"\n' "$name" "${!name}"
  done
  return 0
}

# Anota o agendamento em deploy/status/schedule.json para o painel (aba Deploy) só mostrar, sem mexer.
write_schedule() { # modo, horário/data (texto simples, já validado)
  local dir="$APP_ROOT/deploy/status" next=""
  mkdir -p "$dir"
  chown "$RUN_USER" "$dir" 2>/dev/null || true
  if [[ "$1" == "daily" ]]; then
    next="$(systemctl show followw-deploy.timer -p NextElapseUSecRealtime --value 2>/dev/null || true)"
    [[ -n "$next" ]] && next="$(date -u -d "$next" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || true)"
  fi
  printf '{"mode":"%s","at":"%s","timezone":"%s","next":"%s","saved_at":"%s"}\n' \
    "$(json_esc "$1")" "$(json_esc "${2:-}")" "$(json_esc "$TZ_NAME")" "$(json_esc "$next")" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$dir/.schedule.json.$$"
  mv "$dir/.schedule.json.$$" "$dir/schedule.json"
  chmod a+r "$dir/schedule.json" 2>/dev/null || true
  chown "$RUN_USER" "$dir/schedule.json" 2>/dev/null || true
}

need_root() { [[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }; }
valid_hhmm() { [[ "$1" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]]; }

case "$cmd" in
  daily)
    need_root
    at="${2:-00:00}"
    valid_hhmm "$at" || { echo "Use o formato HH:MM, por exemplo 00:00." >&2; exit 2; }
    # antes de escrever: dentro do texto abaixo o erro seria engolido e o agendamento sairia sem a opção
    validate_env_vars
    cat > /etc/systemd/system/followw-deploy.service <<EOF
[Unit]
Description=Atualiza o Followw a partir do GitHub
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$RUN_USER
WorkingDirectory=$APP_ROOT
$(env_lines)
ExecStart=/usr/bin/bash $APP_ROOT/deploy/update.sh --if-changed
TimeoutStartSec=45min
EOF
    cat > /etc/systemd/system/followw-deploy.timer <<EOF
[Unit]
Description=Horário da atualização diária do Followw

[Timer]
OnCalendar=*-*-* $at:00 $TZ_NAME
Persistent=true
RandomizedDelaySec=0

[Install]
WantedBy=timers.target
EOF
    systemctl daemon-reload
    systemctl enable --now followw-deploy.timer
    write_schedule daily "$at"
    echo "Agendado: todo dia às $at ($TZ_NAME)."
    ;;
  once)
    need_root
    when="${2:?informe a data e hora, por exemplo \"2026-12-21 00:00\"}"
    [[ "$when" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-2][0-9]:[0-5][0-9]$ ]] || { echo "Use o formato \"AAAA-MM-DD HH:MM\"." >&2; exit 2; }
    validate_env_vars
    run_env=()
    for name in MODE BRANCH REMOTE BACKUP_PASSPHRASE_FILE KEEP_BACKUP_DAYS; do
      [[ -n "${!name:-}" ]] && run_env+=("--setenv=$name=${!name}")
    done
    systemd-run --unit="followw-deploy-once-$(date +%s)" --on-calendar="$when:00 $TZ_NAME" \
      --uid="$RUN_USER" --working-directory="$APP_ROOT" \
      "${run_env[@]}" \
      /usr/bin/bash "$APP_ROOT/deploy/update.sh" --if-changed
    write_schedule once "$when"
    echo "Agendado uma vez para $when ($TZ_NAME)."
    ;;
  off)
    need_root
    systemctl disable --now followw-deploy.timer 2>/dev/null || true
    systemctl list-units --all --plain --no-legend 'followw-deploy-once-*.timer' | awk '{print $1}' | xargs -r systemctl stop
    write_schedule off ""
    echo "Agendamentos desligados."
    ;;
  status)
    systemctl list-timers --all --no-pager 'followw-deploy*' || true
    if [[ -s "$APP_ROOT/deploy/status/last-deploy.json" ]]; then
      echo; echo "Último resultado:"; cat "$APP_ROOT/deploy/status/last-deploy.json"
    fi
    ;;
  *) sed -n '2,8p' "$0"; exit 2 ;;
esac
