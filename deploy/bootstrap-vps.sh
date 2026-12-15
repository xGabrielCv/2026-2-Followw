#!/usr/bin/env bash
# Prepara uma VPS Ubuntu/Debian nova para o Followw: Docker, firewall fechado, atualizações automáticas
# e o arquivo de segredos. Rode como root (sudo) na própria VPS. Não é executado por nenhum outro script.
set -euo pipefail

if [[ $EUID -ne 0 ]]; then echo "Rode com sudo." >&2; exit 1; fi
APP_DIR="${APP_DIR:-/opt/followw}"
SSH_PORT="${SSH_PORT:-22}"

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg ufw fail2ban unattended-upgrades git

if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi

# Com o Cloudflare Tunnel nenhuma porta de entrada é necessária, além do SSH.
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp"
if [[ "${DIRECT_HTTPS:-0}" == "1" ]]; then ufw allow 80/tcp; ufw allow 443/tcp; fi
ufw --force enable
systemctl enable --now fail2ban unattended-upgrades

mkdir -p "$APP_DIR"
echo "Pronto. Próximos passos:"
echo "  1) git clone <seu fork> $APP_DIR   (ou copie o repositório)"
echo "  2) cd $APP_DIR && bash deploy/gen-secrets.sh   # cria deploy/production.env com segredos novos"
echo "  3) edite deploy/production.env (PUBLIC_HOST, ADMIN_ALLOWED_IPS, TUNNEL_TOKEN)"
echo "  4) bash deploy/update.sh"
