#!/usr/bin/env bash
# Restaura um backup cifrado. Use primeiro em AMBIENTE ISOLADO de teste.
#   BACKUP_PASSPHRASE_FILE=... deploy/restore.sh deploy/backups/followw-AAAA.dump.gpg [deploy/backups/materials-AAAA.tar.gpg]
# Troca o banco atual, mas só depois de o backup inteiro abrir e ser carregado num banco à parte: arquivo
# errado, frase errada ou cópia estragada param antes, com o site no ar e o banco intacto.
# Serve também para uma VPS nova, onde o papel restrito da API ainda não existe.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# aceita caminho a partir de onde você está ou da pasta deploy/
find_file() {
  local path
  for path in "$1" "$here/$1"; do
    if [[ -f "$path" ]]; then printf '%s/%s' "$(cd "$(dirname "$path")" && pwd)" "$(basename "$path")"; return 0; fi
  done
  echo "Arquivo não encontrado: $1 (nada foi alterado)." >&2
  return 1
}
: "${BACKUP_PASSPHRASE_FILE:?defina BACKUP_PASSPHRASE_FILE}"
passphrase="$(find_file "$BACKUP_PASSPHRASE_FILE")"
dump="$(find_file "${1:?informe o arquivo .dump.gpg}")"
materials=""
[[ -z "${2:-}" ]] || materials="$(find_file "$2")"
cd "$here"

stamp="$(basename "$dump" | sed -E 's/^followw-(.*)\.dump\.gpg$/\1/')"
sums="$(dirname "$dump")/SHA256SUMS-$stamp"
if [[ -f "$sums" ]]; then
  ( cd "$(dirname "$dump")" && sha256sum --check --ignore-missing "$(basename "$sums")" )
else
  echo "Aviso: sem SHA256SUMS para conferir a integridade." >&2
fi
compose=(docker compose -f compose.production.yml --env-file production.env)
unseal() { gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$passphrase" --decrypt "$1"; }
sql() { "${compose[@]}" exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres -qAt "$@"; }
has_db() { [[ "$(sql -c "SELECT count(*) FROM pg_database WHERE datname = '$1'")" == 1 ]]; }

for file in "$dump" ${materials:+"$materials"}; do
  unseal "$file" >/dev/null || { echo "Não abriu: $file. Confira a frase e o arquivo; nada foi alterado." >&2; exit 1; }
done

read -r -p "Isto SUBSTITUI o banco atual por '$(basename "$dump")'. Digite RESTAURAR para continuar: " answer
[[ "$answer" == "RESTAURAR" ]] || { echo "Cancelado."; exit 1; }

stage=carga
on_exit() {
  local code=$?
  [[ $code -ne 0 ]] || return 0
  case "$stage" in
    carga)
      sql -c "DROP DATABASE IF EXISTS followw_novo WITH (FORCE)" || true
      echo "A restauração parou antes da troca: o banco atual está intacto e o site continua no ar." >&2 ;;
    parado)
      "${compose[@]}" up -d api web || true
      echo "A restauração parou antes da troca: o banco atual está intacto e o site foi religado." >&2 ;;
    trocado)
      echo "O backup foi carregado, mas a subida falhou. O banco de antes está guardado como followw_anterior." >&2
      echo "Corrija a causa e rode este mesmo comando de novo." >&2 ;;
  esac
}
trap on_exit EXIT

# 1) carrega num banco à parte, com o site no ar. O papel da API precisa existir para as permissões entrarem;
#    a senha dele quem define é o `migrate`, no fim.
sql -c "DROP DATABASE IF EXISTS followw_novo WITH (FORCE)" -c "CREATE DATABASE followw_novo"
sql -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'followw_app') THEN CREATE ROLE followw_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT; END IF; END \$\$"
unseal "$dump" | "${compose[@]}" exec -T db pg_restore -U postgres -d followw_novo --no-owner --exit-on-error

# 2) para o site, traz os arquivos e troca os bancos de nome
stage=parado
"${compose[@]}" stop api web
if [[ -n "$materials" ]]; then
  unseal "$materials" | "${compose[@]}" run -T --rm --no-deps --entrypoint tar api -C /data -xf -
fi
if has_db followw; then
  # um followw_anterior que já existe é o banco bom de uma tentativa que falhou depois da troca: ele fica
  if has_db followw_anterior; then
    sql -c "DROP DATABASE followw WITH (FORCE)"
  else
    sql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'followw'" >/dev/null
    sql -c "ALTER DATABASE followw RENAME TO followw_anterior"
  fi
fi
stage=trocado
sql -c "ALTER DATABASE followw_novo RENAME TO followw"

# 3) atualiza o esquema, a senha do papel restrito e as políticas RLS sobre o banco restaurado, e sobe
"${compose[@]}" run -T --rm migrate
"${compose[@]}" up -d api web
sql -c "DROP DATABASE IF EXISTS followw_anterior WITH (FORCE)"
echo "Restauração concluída."
