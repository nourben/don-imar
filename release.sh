#!/bin/sh
# Tamponne une nouvelle version : les pages ouvertes se rechargeront d'elles-mêmes.
V=$(date -u +%Y%m%d%H%M%S)
sed -i "s/const APP_VERSION=\"[^\"]*\"/const APP_VERSION=\"$V\"/" index.html
printf '{"version":"%s"}\n' "$V" > version.json
echo "Version $V"
