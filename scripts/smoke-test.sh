#!/usr/bin/env bash
# Post-deploy smoke test: sign in, open the dashboard.
#
# Hits one BASE_URL for both the frontend and (via its /api/* prefix) the
# backend, matching how the real ALB routes a single domain in staging and
# production (see infra/modules/platform — the ALB sends /api/* to the
# backend target group and everything else to the frontend's). Locally this
# same script works unchanged against the frontend container's own port,
# since its vite.config.ts proxy makes /api/* behave the same way.
#
# Required env vars:
#   BASE_URL             e.g. https://staging.doctr8.example (no trailing slash)
#   SMOKE_TEST_EMAIL      a dedicated, non-patient demo account for this environment
#   SMOKE_TEST_PASSWORD   that account's password
#
# Exits non-zero on the first failed check, printing what failed and why.
set -euo pipefail

: "${BASE_URL:?BASE_URL is required, e.g. https://staging.doctr8.example}"
: "${SMOKE_TEST_EMAIL:?SMOKE_TEST_EMAIL is required (a dedicated demo account)}"
: "${SMOKE_TEST_PASSWORD:?SMOKE_TEST_PASSWORD is required}"

fail() {
  echo "SMOKE TEST FAILED: $1" >&2
  exit 1
}

expect_status() {
  local description="$1" expected="$2" actual="$3"
  if [[ "$actual" != "$expected" ]]; then
    fail "$description: expected HTTP $expected, got $actual"
  fi
  echo "ok: $description ($actual)"
}

echo "Smoke testing $BASE_URL"

# 1. Readiness: database reachable, migrations applied.
status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/ready")
expect_status "API is ready" 200 "$status"

# 2. The sign-in page itself loads.
status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/sign-in")
expect_status "sign-in page loads" 200 "$status"

# 3. Sign in for real, against the real backend.
login_response=$(curl -s -w '\n%{http_code}' -X POST "$BASE_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"${SMOKE_TEST_EMAIL}\",\"password\":\"${SMOKE_TEST_PASSWORD}\"}")
login_status="${login_response##*$'\n'}"
login_body="${login_response%$'\n'*}"
expect_status "sign in" 200 "$login_status"

access_token=$(echo "$login_body" | python3 -c 'import sys, json; print(json.load(sys.stdin)["access_token"])')
[[ -n "$access_token" ]] || fail "sign in returned 200 but no access_token in the response body"

# 4. The token actually authenticates against the API.
status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/api/users/me" \
  -H "Authorization: Bearer ${access_token}")
expect_status "signed-in session is accepted by the API" 200 "$status"

# 5. The dashboard shell itself loads (the authenticated app's home route).
status=$(curl -s -o /dev/null -w '%{http_code}' "$BASE_URL/")
expect_status "dashboard page loads" 200 "$status"

echo "Smoke test passed."
