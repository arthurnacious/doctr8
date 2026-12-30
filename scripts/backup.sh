#!/usr/bin/env bash
# Dump a database to a timestamped, custom-format pg_dump file. In staging
# and production, RDS takes automated daily backups itself (see
# infra/modules/database — 35-day retention, point-in-time recovery); this
# script is the "last night's backup" stand-in used to actually test the
# restore drill locally (docs/RUNBOOK.md), and doubles as a manual ad-hoc
# backup tool.
#
# Usage: backup.sh <DATABASE_URL> [output_dir]
set -euo pipefail

DATABASE_URL="${1:?usage: backup.sh <DATABASE_URL> [output_dir]}"
OUT_DIR="${2:-./backups}"
mkdir -p "$OUT_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$OUT_DIR/doctr8-$STAMP.dump"

pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$OUT_FILE"
echo "Backup written to $OUT_FILE"
