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

# Memória dos processos fechada: ninguém anexa depurador nem lê /proc/<pid>/mem, nem como root
# (ptrace_scope=3 só volta com reinício da máquina), e nada é despejado em disco.
cat >/etc/sysctl.d/99-followw.conf <<'SYSCTL'
kernel.yama.ptrace_scope = 3
fs.suid_dumpable = 0
kernel.core_pattern = |/bin/false
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
net.ipv4.tcp_syncookies = 1
net.core.somaxconn = 8192
net.ipv4.tcp_max_syn_backlog = 8192
SYSCTL
sysctl --system >/dev/null

# Kernel travado: nem o root lê a memória do kernel, carrega módulo sem assinatura ou troca o
# kernel em execução. Vale a partir do próximo reinício.
if command -v update-grub >/dev/null; then
  mkdir -p /etc/default/grub.d
  echo 'GRUB_CMDLINE_LINUX_DEFAULT="$GRUB_CMDLINE_LINUX_DEFAULT lockdown=confidentiality"' \
    >/etc/default/grub.d/99-followw-lockdown.cfg
  update-grub >/dev/null
  echo "Reinicie a máquina uma vez para travar o kernel (confira: cat /sys/kernel/security/lockdown)."
fi

mkdir -p "$APP_DIR"
echo "Pronto. Próximos passos:"
echo "  1) git clone <seu fork> $APP_DIR   (ou copie o repositório)"
echo "  2) cd $APP_DIR && bash deploy/gen-secrets.sh   # cria deploy/production.env com segredos novos"
echo "  3) edite deploy/production.env (PUBLIC_HOST, ADMIN_ALLOWED_IPS, TUNNEL_TOKEN)"
echo "  4) bash deploy/update.sh"
