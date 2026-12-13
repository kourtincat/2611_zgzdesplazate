#!/usr/bin/env bash
# Actualizar el VPS a la última versión de GitHub (como root):  bash /opt/zgz-desplazate/deploy/update.sh
set -euo pipefail
cd /opt/zgz-desplazate
sudo -u zgz git pull --ff-only
sudo -u zgz npm ci --no-audit --no-fund
# Versión AAMMDD.N: fecha de hoy (hora de Madrid) y número de despliegue de ese día, apuntado en data/deploys.log.
D=$(TZ=Europe/Madrid date +%y%m%d); LOG=/opt/zgz-desplazate/data/deploys.log; touch "$LOG"
V="$D.$(( $(grep -c "^$D\." "$LOG" || true) + 1 ))"
sudo -u zgz env NODE_OPTIONS=--max-old-space-size=768 APP_VERSION="$V" npm run build
echo "$V $(date -Is) $(git rev-parse --short HEAD)" >> "$LOG"
systemctl restart zgz-desplazate
echo "Actualizado: v$V · $(git log -1 --format='%h %s')"
