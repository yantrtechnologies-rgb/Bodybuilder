#!/bin/bash
# Daily database backup, run as root on the server by the schedule in bodybuilder.yaml.
#   backup.sh <bucket> <region>
# Dumps the whole database, checks the dump can be read, copies it to S3 and keeps the last three on disk.
set -euo pipefail
BUCKET="$1"
REGION="$2"
DIR=/var/backups/bodybuilder
STAMP=$(date -u +%Y-%m-%dT%H%MZ)
FILE="$DIR/bodybuilder-$STAMP.dump"

mkdir -p "$DIR"
chmod 700 "$DIR"
cd /tmp
sudo -u postgres pg_dump --format=custom bodybuilder > "$FILE"
chmod 600 "$FILE"
# A dump that cannot be listed is not a backup: fail loudly instead of uploading it.
TABLES=$(pg_restore --list "$FILE" | grep -c ' TABLE DATA ')
[ "$TABLES" -gt 0 ] || { echo "backup has no table data"; exit 1; }
aws s3 cp "$FILE" "s3://$BUCKET/db/$(basename "$FILE")" --region "$REGION" --only-show-errors
ls -1t "$DIR"/*.dump | tail -n +4 | xargs -r rm -f
echo "backup ok: $(basename "$FILE"), $(du -h "$FILE" | cut -f1), $TABLES tables, copied to s3://$BUCKET/db/"
