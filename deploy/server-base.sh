#!/usr/bin/env bash
# Base de un VPS Ubuntu (24.04 o 26.04) para varios proyectos, cada uno en su subdominio. Ejecutar una vez, como root.
#   - actualizaciones de seguridad automáticas, swap de 2 GB (servidores de 1-2 GB de RAM), cortafuegos (SSH + web)
#   - Node 22 y Caddy (HTTPS automático). Caddy carga un fichero por sitio: /etc/caddy/sites/*.caddy
# Después, cada proyecto añade su /etc/caddy/sites/<proyecto>.caddy y recarga Caddy (ver setup-vps.sh).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get -y upgrade
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

# Swap de 2 GB: compilar (npm run build) con 1 GB de RAM puede quedarse corto.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=20 && echo 'vm.swappiness=20' > /etc/sysctl.d/99-swappiness.conf
fi

# Node 22 (NodeSource)
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Caddy (repositorio oficial)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi
mkdir -p /etc/caddy/sites
# Sin directiva «log»: Caddy no guarda registros de acceso (ni IPs).
cat > /etc/caddy/Caddyfile <<'CADDY'
# Un fichero por sitio en /etc/caddy/sites/ (kourtin.com, desplazate.kourtin.com…).
import /etc/caddy/sites/*.caddy
CADDY
systemctl enable --now caddy

# Cortafuegos: sólo SSH y web
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw --force enable

echo "Base lista: $(node -v), $(caddy version | cut -d' ' -f1), swap $(free -h | awk '/Swap/{print $2}')"
