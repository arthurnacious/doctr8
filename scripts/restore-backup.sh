#!/usr/bin/env bash
# Restore a pg_dump custom-format backup into a FRESH database — never the
# source, never anything already in use — and check that what came back
# looks like a real, complete doctr8 database. This is the scripted half of
# the restore drill documented in docs/RUNBOOK.md.
#
# Usage: restore-backup.sh <backup_file> <ADMIN_DATABASE_URL> <restored_db_name>
#   ADMIN_DATABASE_URL: any database on the target server with permission to
#     CREATE DATABASE (e.g. postgres://user:pass@host:5432/postgres).
#   restored_db_name: must end in _restore_test (refused otherwise, same
#     safety rule as tests/e2e/run.sh's _test suffix check) so this can
#     never be pointed at a real database by mistake. Dropped and recreated
#     every run.
set -euo pipefail

BACKUP_FILE="${1:?usage: restore-backup.sh <backup_file> <ADMIN_DATABASE_URL> <restored_db_name>}"
ADMIN_URL="${2:?usage: restore-backup.sh <backup_file> <ADMIN_DATABASE_URL> <restored_db_name>}"
DB_NAME="${3:?usage: restore-backup.sh <backup_file> <ADMIN_DATABASE_URL> <restored_db_name>}"

[[ "$DB_NAME" == *_restore_test ]] || {
  echo "restored_db_name must end in _restore_test (got '$DB_NAME')" >&2
  exit 2
}
[[ -f "$BACKUP_FILE" ]] || {
  echo "backup file not found: $BACKUP_FILE" >&2
  exit 2
}

echo "Dropping and recreating $DB_NAME..."
psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)"
psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DB_NAME\""

RESTORE_URL="${ADMIN_URL%/*}/$DB_NAME"

echo "Restoring $BACKUP_FILE into $DB_NAME..."
pg_restore --no-owner --no-privileges --dbname="$RESTORE_URL" "$BACKUP_FILE"

echo "Checking the restore..."
run_sql() { psql "$RESTORE_URL" -q -t -A -c "$1"; }

migrations="$(run_sql "SELECT count(*) FROM _sqlx_migrations WHERE success")"
echo "  migrations applied: $migrations"
[[ "$migrations" -gt 0 ]] || {
  echo "FAIL: no applied migrations found in the restored database" >&2
  exit 1
}

failed="$(run_sql "SELECT count(*) FROM _sqlx_migrations WHERE NOT success")"
[[ "$failed" -eq 0 ]] || {
  echo "FAIL: $failed migration(s) recorded as failed in the restored database" >&2
  exit 1
}

for table in tenants users persons patients; do
  exists="$(run_sql "SELECT to_regclass('public.$table') IS NOT NULL")"
  [[ "$exists" == "t" ]] || {
    echo "FAIL: expected table '$table' is missing from the restored database" >&2
    exit 1
  }
  count="$(run_sql "SELECT count(*) FROM $table")"
  echo "  $table: $count rows"
done

echo "PASS restore of $BACKUP_FILE into $DB_NAME looks healthy."
