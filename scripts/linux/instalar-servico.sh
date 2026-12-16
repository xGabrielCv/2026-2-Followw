#!/usr/bin/env bash
# Instala o modo 24/7 como serviço do systemd: liga junto com a VPS e reinicia se cair.
#   sudo scripts/linux/instalar-servico.sh [usuario]
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Rode com sudo.' >&2; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
USUARIO="${1:-${SUDO_USER:-}}"
[[ -n "$USUARIO" && "$USUARIO" != root ]] || { echo 'Informe o usuário que roda o Followw (não root).' >&2; exit 1; }
CAMINHO="$(sudo -u "$USUARIO" bash -lc 'echo $PATH')"
sed -e "s|__USUARIO__|$USUARIO|g" -e "s|__PASTA__|$ROOT|g" -e "s|__PATH__|$CAMINHO|g" \
    "$ROOT/scripts/linux/followw.service" >/etc/systemd/system/followw.service
systemctl daemon-reload
systemctl enable --now followw
systemctl --no-pager status followw | head -n 5
