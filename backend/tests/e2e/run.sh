#!/usr/bin/env bash
# End-to-end tests for every module.
# Recreates the test database (TEST_DATABASE_URL, from the environment or
# backend/.env), applies migrations with `doctr8-api migrate`, starts the API
# with DATABASE_ROLE=doctr8_app (RLS enforced), runs every suite, and checks
# the debug log for test patients' personal details.
# Needs: psql, curl, jq on PATH, a reachable Postgres, and (for the
# documents suite) MinIO at S3_ENDPOINT — `docker compose up -d minio` from
# the repo root.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$(mktemp -d)"
API_PORT="${E2E_API_PORT:-38080}"
SRV=""

cleanup() {
  [[ -n "$SRV" ]] && kill "$SRV" 2>/dev/null && wait "$SRV" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT

if [[ -z "${TEST_DATABASE_URL:-}" && -f "$ROOT/.env" ]]; then
  TEST_DATABASE_URL="$(sed -n 's/^TEST_DATABASE_URL=//p' "$ROOT/.env" | tail -1)"
fi
: "${TEST_DATABASE_URL:?set TEST_DATABASE_URL (e.g. in backend/.env)}"
DB_NAME="${TEST_DATABASE_URL##*/}"; DB_NAME="${DB_NAME%%\?*}"
ADMIN_URL="${TEST_DATABASE_URL%/*}/postgres"
# This database is dropped on every run: refuse anything that isn't clearly a test database.
[[ "$DB_NAME" == *_test ]] || { echo "TEST_DATABASE_URL must point at a database whose name ends in _test (got '$DB_NAME')"; exit 2; }

cargo build --quiet --manifest-path "$ROOT/Cargo.toml" --bins --examples

psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)" -c "CREATE DATABASE \"$DB_NAME\""
MIGRATION_DATABASE_URL="$TEST_DATABASE_URL" RUST_LOG=warn "$ROOT/target/debug/doctr8-api" migrate
PSQL="psql $TEST_DATABASE_URL -q -v ON_ERROR_STOP=1"

DATABASE_URL="$TEST_DATABASE_URL" DATABASE_ROLE=doctr8_app \
JWT_SECRET="e2e-secret-e2e-secret-e2e-secret-e2e" \
FIELD_ENCRYPTION_KEY="ZTJlLXRlc3Qta2V5LTMyLWJ5dGVzLWV4YWN0bHkhISE=" \
BIND_ADDR="127.0.0.1:$API_PORT" COOKIE_SECURE=false RUST_LOG=debug \
REMINDER_DISPATCH_TICK_SECS=2 \
RETENTION_REVIEW_TICK_SECS=2 \
  "$ROOT/target/debug/doctr8-api" >"$WORK/api.log" 2>&1 &
SRV=$!

for _ in $(seq 100); do curl -sf "127.0.0.1:$API_PORT/health" >/dev/null && break; sleep 0.1; done
curl -sf "127.0.0.1:$API_PORT/health" >/dev/null || { echo "API did not start:"; cat "$WORK/api.log"; exit 1; }

set +e
status=0
for suite in access people billing documents consent booking reporting clinical cashup ledger compliance security; do
  echo "##### $suite"
  "$ROOT/tests/e2e/$suite.sh" "http://127.0.0.1:$API_PORT" "$PSQL" | tee "$WORK/$suite.result"
  grep -q 'RESULT: .* 0 failed' "$WORK/$suite.result" || status=1
done

# Personal details used by the suites must never reach the API log. Two
# checks: the specific names/numbers the fixtures actually use (exact, but
# only catches what we already know about), and the *shape* of an ID number
# or email address (catches anything that looks like one, even values no
# fixture here uses yet).
echo "##### privacy"
PII='Nkosi|Thandi|Dlamini|Mokoena|Khumalo|Zanele|Mthembu|Bongani|12 Long St|9002150123088|8507045000086|8001015009087|1203105000086|0825551234|thabo@example|Palesa|Mokhele|Lefifi|Oneperson'
ID_NUMBER_RE='\b[0-9]{13}\b'
EMAIL_RE='[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'

privacy_failed=0
if grep -Eiq "$PII" "$WORK/api.log"; then
  echo "  FAIL known test patients' personal details found in API log:"
  grep -Eio "$PII" "$WORK/api.log" | sort | uniq -c
  privacy_failed=1
fi
if grep -Eq "$ID_NUMBER_RE" "$WORK/api.log"; then
  echo "  FAIL a 13-digit, ID-number-shaped value was found in API log:"
  grep -Eo "$ID_NUMBER_RE" "$WORK/api.log" | sort -u
  privacy_failed=1
fi
if grep -Eq "$EMAIL_RE" "$WORK/api.log"; then
  echo "  FAIL an email address was found in API log:"
  grep -Eo "$EMAIL_RE" "$WORK/api.log" | sort -u
  privacy_failed=1
fi
if [[ $privacy_failed -eq 0 ]]; then
  echo "  PASS no personal details, ID numbers or emails in $(wc -l < "$WORK/api.log") lines of debug log"
else
  status=1
fi

[[ $status -ne 0 ]] && { echo "--- api log (tail):"; tail -50 "$WORK/api.log"; }
exit $status
