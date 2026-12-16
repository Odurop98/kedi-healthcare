#!/usr/bin/env bash
# Usage: DATABASE_URL=... ./scripts/backup.sh [folder]      Restore: see docs/DEPLOYMENT.md
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL first}"
folder="${1:-backups}"; mkdir -p "$folder"; umask 077
file="$folder/kedi-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump "$DATABASE_URL" --format=custom --no-owner --file="$file"
pg_restore --list "$file" > /dev/null
echo "Saved and checked $file. It holds customer details, so keep it private."
