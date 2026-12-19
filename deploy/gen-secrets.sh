#!/usr/bin/env bash
# Cria deploy/production.env a partir do modelo, com segredos aleatórios novos. Nunca sobrescreve.
set -euo pipefail
cd "$(dirname "$0")"
if [[ -e production.env ]]; then echo "production.env já existe; nada foi alterado." >&2; exit 1; fi
secret() { python3 -c "import secrets; print(secrets.token_urlsafe(48))"; }
umask 077
sed \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(secret)|" \
  -e "s|^APP_DB_PASSWORD=.*|APP_DB_PASSWORD=$(secret)|" \
  -e "s|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=$(secret)|" \
  -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(secret)|" \
  -e "s|^RATE_LIMIT_SECRET_KEY=.*|RATE_LIMIT_SECRET_KEY=$(secret)|" \
  -e "s|^SEAT_COURIER_TOKEN=.*|SEAT_COURIER_TOKEN=$(secret)|" \
  -e "s|^NTFY_PUBLISHER_PASSWORD=.*|NTFY_PUBLISHER_PASSWORD=$(secret)|" \
  -e "s|^NTFY_READER_PASSWORD=.*|NTFY_READER_PASSWORD=$(secret)|" \
  production.env.example > production.env
echo "Criado deploy/production.env. Guarde uma cópia da DATA_ENCRYPTION_KEY FORA da VPS:"
echo "sem ela o conteúdo cifrado não volta. Agora edite PUBLIC_HOST, ADMIN_ALLOWED_IPS e TUNNEL_TOKEN."
