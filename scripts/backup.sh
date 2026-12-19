#!/usr/bin/env bash
# Daily DB backup: custom-format pg_dump, keeps the last 14 days.
# Usage: DATABASE_URL=... ./scripts/backup.sh [dir]
set -euo pipefail
DIR="${1:-./backups}"
mkdir -p "$DIR"
URL="${DATABASE_URL%%\?*}"   # pg_dump does not accept ?schema=
FILE="$DIR/sumesh_erp_$(TZ=Asia/Kolkata date +%Y%m%d_%H%M).dump"
pg_dump --format=custom --no-owner "$URL" -f "$FILE"
find "$DIR" -name 'sumesh_erp_*.dump' -mtime +14 -delete
echo "Backup written: $FILE"
