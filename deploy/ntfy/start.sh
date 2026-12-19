#!/bin/sh
# Sobe o servidor de notificações (ntfy) com acesso fechado: ninguém lê nem escreve sem senha.
# Dois usuários, criados/atualizados a cada subida a partir do production.env:
#   followw-publisher  só escreve (a API usa);  followw-leitor  só lê (o seu celular usa).
set -eu
: "${NTFY_PUBLISHER_PASSWORD:?defina NTFY_PUBLISHER_PASSWORD}" "${NTFY_READER_PASSWORD:?defina NTFY_READER_PASSWORD}"
prefix="${NTFY_TOPIC_PREFIX:-followw}"
case "$prefix" in
  ''|*[!a-z0-9-]*) echo "NTFY_TOPIC_PREFIX inválido: use letras minúsculas, números e hífen." >&2; exit 2 ;;
esac
add() {
  if NTFY_PASSWORD="$2" ntfy user add --role=user "$1" >/dev/null 2>&1; then :; else NTFY_PASSWORD="$2" ntfy user change-pass "$1" >/dev/null; fi
}
add followw-publisher "$NTFY_PUBLISHER_PASSWORD"
add followw-leitor "$NTFY_READER_PASSWORD"
ntfy access --reset followw-publisher >/dev/null
ntfy access --reset followw-leitor >/dev/null
ntfy access followw-publisher "${prefix}-*" write-only
ntfy access followw-leitor "${prefix}-*" read-only
exec ntfy serve
