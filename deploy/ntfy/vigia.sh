#!/bin/sh
# Vigia reserva: avisa quando a PRÓPRIA API não responde (aí ela não consegue avisar sozinha).
# Só olha a API; o resto (banco, disco, relatório...) é a API quem avisa. Segue o que está ligado no
# painel: a API grava em /state/vigia.json se o aviso "O site saiu do ar" está ligado e em qual tópico.
set -u
export TZ="${TZ:-America/Sao_Paulo}"
URL="${VIGIA_API_URL:-http://api:8000/live}"
NTFY="${VIGIA_NTFY_URL:-http://ntfy:8081}"
AUTH="$(printf '%s:%s' "${NTFY_USER:-followw-publisher}" "${NTFY_PASSWORD:?defina NTFY_PASSWORD}" | base64 | tr -d '\n')"
STATE=/state/vigia.json
fails=0; good=0; down_since=0; alerted=0; last=0
now() { date +%s; }
clock() { date -d "@$1" +%H:%M 2>/dev/null || date -r "$1" +%H:%M; }
topic() { sed -n 's/.*"topic":"\([a-z0-9-]*\)".*/\1/p' "$STATE" 2>/dev/null | head -n1; }
enabled() { grep -q '"on":true' "$STATE" 2>/dev/null; }
send() { # título, mensagem (já com \n), prioridade
  t="$(topic)"; [ -n "$t" ] || t="${NTFY_TOPIC_PREFIX:-followw}-urgente"
  wget -q -O /dev/null --timeout=8 --header "Authorization: Basic $AUTH" --header 'Content-Type: application/json' \
    --post-data "{\"topic\":\"$t\",\"title\":\"$1\",\"message\":\"$2\",\"priority\":$3}" "$NTFY/" || true
}
span() { m=$(( ($1) / 60 )); if [ "$m" -lt 1 ]; then echo "menos de 1 minuto"; elif [ "$m" -lt 60 ]; then echo "$m minutos"; else echo "$((m/60)) h e $((m%60)) min"; fi; }
while true; do
  if wget -q -O /dev/null --timeout=6 --header 'X-Forwarded-Proto: https' "$URL"; then
    fails=0; good=$((good + 1))
    if [ "$alerted" = 1 ] && [ "$good" -ge 2 ]; then
      alerted=0
      enabled && send "🟢 O Followw voltou" "Ficou fora do ar por $(span $(( $(now) - down_since ))) (das $(clock "$down_since") às $(clock "$(now)")).\\nJá está funcionando de novo.\\n\\n👉 Não precisa fazer nada." 3
    fi
  else
    good=0; fails=$((fails + 1))
    [ "$fails" = 1 ] && down_since="$(now)"
    if [ "$fails" -ge 3 ]; then
      n="$(now)"
      if enabled; then
        if [ "$alerted" = 0 ] || [ $(( n - last )) -ge 10800 ]; then
          alerted=1; last="$n"
          send "🔴 O Followw saiu do ar" "O site parou de responder às $(clock "$down_since").\\n\\n❗ Quer dizer: ninguém consegue entrar no app agora.\\n\\n👉 O que fazer: veja no site da hospedagem (a VPS) se o servidor está ligado e reinicie o Followw." 5
        fi
      else
        alerted=0
      fi
    fi
  fi
  sleep 60
done
