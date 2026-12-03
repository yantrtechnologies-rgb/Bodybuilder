#!/bin/bash
# Copies optional app settings from Parameter Store to the server and restarts the app. Run as root.
#   sync-settings.sh <region>
# Every parameter under /bodybuilder/env/ becomes one setting: /bodybuilder/env/PLATFORM_RZP_KEY_ID -> PLATFORM_RZP_KEY_ID.
# This is how secrets (payment keys, WhatsApp token, DLT IDs) reach the app without anyone logging in to the server.
# The settings made when the server was created (database, sign-in secret, port) cannot be changed from here.
set -euo pipefail
REGION="$1"
PREFIX=/bodybuilder/env/
OUT=/etc/bodybuilder.extra.env
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
aws ssm get-parameters-by-path --region "$REGION" --path "$PREFIX" --with-decryption \
  --query 'Parameters[].[Name,Value]' --output text > "$TMP.raw"
trap 'rm -f "$TMP" "$TMP.raw"' EXIT
COUNT=0
while IFS=$'\t' read -r NAME VALUE; do
  [ -n "$NAME" ] || continue
  KEY="${NAME#"$PREFIX"}"
  if ! [[ "$KEY" =~ ^[A-Z][A-Z0-9_]*$ ]]; then echo "skipped $NAME: the name must be capitals, digits and underscores"; continue; fi
  case "$KEY" in NODE_ENV|PORT|DATABASE_URL|AUTH_SECRET|PGLITE_DIR) echo "skipped $KEY: fixed when the server was created"; continue;; esac
  # systemd reads the value inside double quotes; refuse the few characters that would break out of them
  if [[ "$VALUE" == *'"'* || "$VALUE" == *'\'* ]]; then echo "skipped $KEY: the value contains a quote or backslash"; continue; fi
  printf '%s="%s"\n' "$KEY" "$VALUE" >> "$TMP"
  echo "set $KEY"
  COUNT=$((COUNT + 1))
done < "$TMP.raw"
install -m 600 -o root -g root "$TMP" "$OUT"
mkdir -p /etc/systemd/system/bodybuilder.service.d
printf '[Service]\nEnvironmentFile=-%s\n' "$OUT" > /etc/systemd/system/bodybuilder.service.d/extra-env.conf
systemctl daemon-reload
systemctl restart bodybuilder
echo "settings synced: $COUNT applied, app restarted"
