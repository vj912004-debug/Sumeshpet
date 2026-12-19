#!/usr/bin/env bash
# Restore a backup made by backup.sh. DESTRUCTIVE: replaces existing objects.
# Usage: DATABASE_URL=... ./scripts/restore.sh backups/sumesh_erp_YYYYMMDD_HHMM.dump
set -euo pipefail
FILE="${1:?path to .dump file}"
URL="${DATABASE_URL%%\?*}"
read -r -p "Restore $FILE into $URL? This overwrites data. Type YES: " ok
[ "$ok" = "YES" ] || { echo "Aborted."; exit 1; }
pg_restore --clean --if-exists --no-owner -d "$URL" "$FILE"
echo "Restore complete."
