#!/usr/bin/env bash
# Instala ZGZ Desplázate en un VPS ya preparado con server-base.sh (Node 22 + Caddy con /etc/caddy/sites/).
# Ejecutar como root:   bash setup-vps.sh desplazate.kourtin.com
# Antes: el DNS del (sub)dominio debe apuntar a la IP del VPS (registros A/AAAA, o un comodín *.tudominio).
set -euo pipefail
SITE="${1:?Uso: setup-vps.sh subdominio.tudominio.com}"
REPO="https://github.com/kourtincat/2611_zgzdesplazate.git"
APP=/opt/zgz-desplazate

command -v node >/dev/null && command -v caddy >/dev/null || { echo "Falta la base: ejecuta antes server-base.sh"; exit 1; }

# Usuario sin privilegios y código
id zgz >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin zgz
if [ ! -d "$APP/.git" ]; then git clone "$REPO" "$APP"; fi
chown -R zgz:zgz "$APP"
git config --system --add safe.directory "$APP" 2>/dev/null || true
cd "$APP"
sudo -u zgz mkdir -p data
sudo -u zgz npm ci --no-audit --no-fund
sudo -u zgz env NODE_OPTIONS=--max-old-space-size=768 npm run build

# Variables (el token del buzón se genera una vez y se guarda aquí)
if [ ! -f /etc/zgz-desplazate.env ]; then
  cat > /etc/zgz-desplazate.env <<ENV
PORT=8080
HOST=127.0.0.1
SITE_URL=https://$SITE
FEEDBACK_TOKEN=$(openssl rand -hex 24)
ENV
  chmod 600 /etc/zgz-desplazate.env
fi

cp deploy/zgz-desplazate.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable zgz-desplazate && systemctl restart zgz-desplazate

# Su sitio en Caddy (HTTPS automático)
# (mismo contenido que deploy/Caddyfile; sin directiva «log»: no se guardan registros de acceso ni IPs)
cat > /etc/caddy/sites/zgz-desplazate.caddy <<CADDY
$SITE {
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Frame-Options "DENY"
		Permissions-Policy "geolocation=(self), camera=(), microphone=()"
		-Server
	}
	reverse_proxy 127.0.0.1:8080
}
CADDY
caddy validate --config /etc/caddy/Caddyfile >/dev/null && systemctl reload caddy

echo "Listo: https://$SITE  (token del buzón en /etc/zgz-desplazate.env)"
