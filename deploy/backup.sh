#!/usr/bin/env bash
# Cópia de segurança CIFRADA do banco e dos materiais.
#   BACKUP_PASSPHRASE_FILE=/caminho/fora/do/repo/frase.txt deploy/backup.sh [pasta-destino]
# A frase fica FORA deste diretório e fora da VPS (guarde também em outro lugar seguro): sem ela o backup
# não abre. gpg com AES-256 (cifra autenticada, MDC). Os arquivos nunca ficam em claro no disco.
# O arquivo só ganha o nome definitivo depois de abrir de novo com a frase; cópia pela metade é apagada.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
: "${BACKUP_PASSPHRASE_FILE:?defina BACKUP_PASSPHRASE_FILE (arquivo com a frase, fora do repositório)}"
[ -s "$BACKUP_PASSPHRASE_FILE" ] || { echo "Frase de backup ausente ou vazia." >&2; exit 1; }
command -v gpg >/dev/null || { echo "gpg não encontrado." >&2; exit 1; }
umask 077
passphrase="$(cd "$(dirname "$BACKUP_PASSPHRASE_FILE")" && pwd)/$(basename "$BACKUP_PASSPHRASE_FILE")"
dest="${1:-$here/backups}"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
cd "$here"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
dump="followw-$stamp.dump.gpg"
materials="materials-$stamp.tar.gpg"
trap 'rm -f "$dest/$dump.parcial" "$dest/$materials.parcial"' EXIT
compose=(docker compose -f compose.production.yml --env-file production.env)
seal() { gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$passphrase" \
  --symmetric --cipher-algo AES256 --compress-algo none -o "$1"; }
unseal() { gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$passphrase" --decrypt "$1"; }

"${compose[@]}" exec -T db pg_dump -U postgres -d followw --format=custom --no-owner --exclude-table-data='public.seat_*' | seal "$dest/$dump.parcial"
"${compose[@]}" run -T --rm --no-deps --entrypoint tar api -C /data -cf - materials | seal "$dest/$materials.parcial"
# confere: os dois abrem com a frase, o PostgreSQL reconhece o banco e o tar reconhece os arquivos
unseal "$dest/$dump.parcial" >/dev/null
unseal "$dest/$materials.parcial" | tar -tf - >/dev/null
# o pg_restore lê só o índice e fecha a entrada antes do fim: por isso sem `pipefail` aqui
tables="$(set +o pipefail; unseal "$dest/$dump.parcial" 2>/dev/null | "${compose[@]}" exec -T db pg_restore --list | grep -c 'TABLE DATA' || true)"
[[ "$tables" -gt 0 ]] || { echo "O backup do banco saiu sem tabelas; nada foi guardado." >&2; exit 1; }
mv "$dest/$dump.parcial" "$dest/$dump"
mv "$dest/$materials.parcial" "$dest/$materials"
( cd "$dest" && sha256sum "$dump" "$materials" > "SHA256SUMS-$stamp" )
echo "Backup cifrado e conferido em $dest ($stamp). A DATA_ENCRYPTION_KEY NÃO está aqui: guarde-a separadamente."
