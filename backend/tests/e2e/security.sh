#!/usr/bin/env bash
# Cross-cutting security checks that don't belong to one domain suite:
# a broad "holds zero permissions" sweep across representative endpoints
# from every module, and cross-tenant WebSocket isolation. Two of the
# four checks Stage 4 asked for live elsewhere already and aren't
# duplicated here: refresh token reuse detection (tests/e2e/access.sh,
# "refresh rotation + reuse detection + logout") and disguised file
# upload (tests/e2e/documents.sh, "content-type is sniffed, not trusted
# from the request"). Cross-tenant access to the API and to file
# downloads is also already exercised per-domain throughout every other
# suite; this file adds a WebSocket-specific version of it.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }
WS="${B/http:/ws:}/ws"
PROBE="$(cd "$(dirname "$0")/../.." && pwd)/target/debug/examples/ws_probe"

echo "== setup: tenant A (owner) and a user with no permissions at all"
req POST /users "" '{"email":"owner@security.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@security.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Security Clinic","slug":"security-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)

req POST /roles "$T" '{"name":"Nobody","permissions":[]}'; NOROLE=$(j .id)
check "a role with zero permissions can be created" 201 $CODE
check "...and really has none" 0 "$(j '.permissions | length')"
req POST /users "" '{"email":"nobody@security.co.za","full_name":"No Body","password":"another good password"}'; NOUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$NOUSER', 'active', now())"
req PUT /members/$NOUSER/roles "$T" "{\"role_ids\":[\"$NOROLE\"]}"
req POST /auth/login "" "{\"email\":\"nobody@security.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/nobody"; N=$(j .access_token)
check "nobody really holds zero permissions" 0 "$(j '.permissions | length')"

echo "== a permissionless user is rejected everywhere, not just where each suite happens to check"
BOGUS=$(uuidgen 2>/dev/null || echo "00000000-0000-0000-0000-000000000000")
deny() { # method path description
  req "$1" "$2" "$N"
  [[ $CODE == 401 || $CODE == 403 ]] && { echo "  PASS $3 -> $CODE"; ((pass++)); } || { echo "  FAIL $3: expected [401 or 403] got [$CODE]"; ((fail++)); }
}
deny GET /members "members.view: list members"
deny GET /roles "roles.view: list roles"
deny GET /patient-files/settings "patients.view: file settings"
deny GET "/persons/$BOGUS" "patients.view: get a person"
deny GET "/accounts/$BOGUS" "accounts.view: get an account"
deny GET /reports/kpis "reports.view: dashboard KPIs"
deny GET /ledger/balance-check "reports.financial: ledger balance check"
deny GET /cashup "billing.view: cash-up summary"
deny GET /encounters "patients.view: recent encounters"
deny GET /appointments "diary.view: appointment list"
deny GET /locations "diary.view: location list"
deny GET "/persons/$BOGUS/access-log" "compliance.view_access_log: access log"
deny GET "/persons/$BOGUS/data-requests" "compliance.manage_data_requests: data requests"
deny GET /compliance/retention-flags "compliance.manage_retention: retention flags"
deny GET /compliance/retention-settings "compliance.manage_retention: retention settings"

echo "== cross-tenant WebSocket isolation"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Thandi","last_name":"Alone"}}}],"guarantor":{"patient":0}}'
check "tenant A's patient file created" 201 $CODE

req POST /users "" '{"email":"owner2@security.co.za","full_name":"Dr Other","password":"a totally different password"}'
req POST /auth/login "" '{"email":"owner2@security.co.za","password":"a totally different password"}' "$J/owner2"
T2=$(j .access_token)
req POST /tenants "$T2" '{"name":"Other Security Clinic","slug":"other-security-clinic"}'; P2=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P2\"}" "$J/owner2"; T2=$(j .access_token)
check "tenant B's owner has every permission tenant A's event needs (patients.view)" true \
  "$(j '.permissions | any(.=="patients.view")')"

"$PROBE" "$WS" "$T2" > "$J/ws_b" 2>/dev/null & PROBE_B=$!
for _ in $(seq 50); do [[ -s $J/ws_b ]] && break; sleep 0.1; done
check "tenant B's socket is ready" ready "$(head -1 "$J/ws_b" | jq -r .type)"
BEFORE=$(wc -l <"$J/ws_b")

# Fires a tenant-wide PatientFileChanged event in tenant A (see
# accounts::service::announce_files, called from patients::create_file).
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Second","last_name":"Visit"}}}],"guarantor":{"patient":0}}'
check "a second file in tenant A is created, firing another event" 201 $CODE
sleep 1
kill "$PROBE_B" 2>/dev/null; wait "$PROBE_B" 2>/dev/null
check "tenant B's socket received nothing new from tenant A's event" "$BEFORE" "$(wc -l <"$J/ws_b")"

summary
