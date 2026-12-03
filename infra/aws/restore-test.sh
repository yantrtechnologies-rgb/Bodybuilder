#!/bin/bash
# Restore rehearsal, run as root on the server. Touches nothing live:
# it downloads the newest backup from S3, restores it into a scratch database, counts rows and drops the scratch database.
#   restore-test.sh <bucket> <region>
set -euo pipefail
BUCKET="$1"
REGION="$2"
KEY=$(aws s3 ls "s3://$BUCKET/db/" --region "$REGION" | sort | tail -n 1 | awk '{print $4}')
[ -n "$KEY" ] || { echo "no backups in the bucket"; exit 1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"; cd /tmp; sudo -u postgres dropdb --if-exists bodybuilder_restore_test' EXIT
aws s3 cp "s3://$BUCKET/db/$KEY" "$TMP/restore.dump" --region "$REGION" --only-show-errors
chmod 755 "$TMP"; chmod 644 "$TMP/restore.dump"
cd /tmp
sudo -u postgres dropdb --if-exists bodybuilder_restore_test
sudo -u postgres createdb bodybuilder_restore_test
sudo -u postgres pg_restore --no-owner --exit-on-error --dbname=bodybuilder_restore_test "$TMP/restore.dump"
count() { sudo -u postgres psql -d "$1" -Atc "SELECT (SELECT COUNT(*) FROM users) || ' users, ' || (SELECT COUNT(*) FROM gyms) || ' gyms, ' || (SELECT COUNT(*) FROM members) || ' members, ' || (SELECT COUNT(*) FROM saas_plans) || ' plans'"; }
echo "restored $KEY into a scratch database"
echo "restored copy: $(count bodybuilder_restore_test)"
echo "live database: $(count bodybuilder)"
