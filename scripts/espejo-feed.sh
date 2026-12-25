#!/usr/bin/env bash
# Sube a la rama `feed` una copia del RSS «Alteraciones del servicio» de Avanza, descargada desde ESTE equipo.
# Desde 25/12/2026 la web de Avanza responde 403 a IPs de centros de datos (el servidor, GitHub Actions), así que
# el servidor lee esta copia (server/alerts.mjs, MIRROR) cuando el feed directo falla. Uso manual:
#   bash scripts/espejo-feed.sh
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE=$(git remote get-url origin)
FEED="https://zaragoza.avanzagrupo.com/category/alteraciones-del-servicio/feed/"
UA="Mozilla/5.0 (ZGZ Desplazate)"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsS -m 30 --retry 2 -A "$UA" -H "Accept: application/rss+xml" "$FEED" -o "$TMP/alteraciones-1.xml"
curl -fsS -m 30 --retry 2 -A "$UA" -H "Accept: application/rss+xml" "$FEED?paged=2" -o "$TMP/alteraciones-2.xml" || rm -f "$TMP/alteraciones-2.xml"
grep -q "<item>" "$TMP/alteraciones-1.xml" || { echo "El feed no trae entradas"; exit 1; }
date -u +%Y-%m-%dT%H:%M:%SZ > "$TMP/updated.txt"
cd "$TMP"
git init -q -b feed
git -c user.name="espejo-feed" -c user.email="espejo-feed@users.noreply.github.com" add -A
git -c user.name="espejo-feed" -c user.email="espejo-feed@users.noreply.github.com" commit -q -m "Feed de alteraciones $(cat updated.txt)"
git push -q --force "$REMOTE" feed
echo "Rama feed actualizada: $(grep -c '<item>' alteraciones-1.xml) entradas (pág. 1) · $(cat updated.txt)"
