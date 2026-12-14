#!/usr/bin/env bash
# POPIA consent e2e: recording consent/withdrawal, listing history (never
# overwritten), permissions, validation, audit log, merge, isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

echo "== setup"
req POST /users "" '{"email":"owner@consent.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@consent.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Consent Clinic","slug":"consent-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
req POST /persons "$T" '{"first_name":"Palesa","last_name":"Mokhele"}'; PERSON1=$(j .id)

# A viewer who can see but not record consent.
req POST /roles "$T" '{"name":"Viewer","permissions":["patients.view","consent.view"]}'; VROLE=$(j .id)
req POST /users "" '{"email":"viewer@consent.co.za","full_name":"Con Viewer","password":"another good password"}'; VUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$VUSER', 'active', now())"
req PUT /members/$VUSER/roles "$T" "{\"role_ids\":[\"$VROLE\"]}"
req POST /auth/login "" "{\"email\":\"viewer@consent.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/viewer"; V=$(j .access_token)

echo "== recording consent"
req POST /persons/$PERSON1/consent "$T" '{"consent_type":"processing","status":"given","note":"Signed on intake form"}'
check "record succeeds" 201 $CODE
C1=$(j .id)
check "type recorded" processing "$(j .consent_type)"
check "status recorded" given "$(j .status)"
check "note kept" "Signed on intake form" "$(j .note)"

req POST /persons/$PERSON1/consent "$T" '{"consent_type":"marketing","status":"given"}'
check "a second, independent consent type" 201 $CODE

req POST /persons/$PERSON1/consent "$V" '{"consent_type":"processing","status":"given"}'
check "viewer (no consent.manage) can't record -> 403" 403 $CODE

req POST /persons/$PERSON1/consent "$T" '{"consent_type":"bogus","status":"given"}'
check "unknown consent type -> 422" 422 $CODE

echo "== listing and history"
req GET /persons/$PERSON1/consent "$T"
check "two consent records so far" 2 "$(jq length <<<"$BODY")"
req GET /persons/$PERSON1/consent "$V"
check "viewer can list" 2 "$(jq length <<<"$BODY")"

# Withdrawing never overwrites: it's a new row, newest first.
req POST /persons/$PERSON1/consent "$T" '{"consent_type":"marketing","status":"withdrawn","note":"Asked to stop emails"}'
check "withdrawal recorded" 201 $CODE
req GET /persons/$PERSON1/consent "$T"
check "history keeps every row" 3 "$(jq length <<<"$BODY")"
check "current state is just the latest row per type" withdrawn \
  "$(jq -r '[.[] | select(.consent_type=="marketing")][0].status' <<<"$BODY")"
check "the earlier grant is still there, untouched" given \
  "$(jq -r '[.[] | select(.consent_type=="marketing")][1].status' <<<"$BODY")"
check "newest first" "withdrawn given given" "$(jq -r '[.[].status] | join(" ")' <<<"$BODY")"

echo "== audit log"
check "every recording is audited" 3 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='consent.recorded' AND entity_id='$PERSON1'")"
check "audit details carry enum values, never the note or a name" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='consent.recorded' AND details::text ~* 'Palesa|Mokhele|intake|emails'")"

echo "== merge moves consent history too"
req POST /persons "$T" '{"first_name":"Palesa","last_name":"Dupe"}'; PERSON2=$(j .id)
req POST /persons/$PERSON2/consent "$T" '{"consent_type":"processing","status":"given"}'
C2=$(j .id)
req POST /persons/merge "$T" "{\"keep_person_id\":\"$PERSON1\",\"merge_person_ids\":[\"$PERSON2\"],\"fields\":{\"first_name\":\"Palesa\",\"last_name\":\"Mokhele\"}}"
check "merge succeeds" 200 $CODE
req GET /persons/$PERSON1/consent "$T"
check "the merged person's consent history now shows under the kept record" "$C2" "$(j '.[0].id')"

echo "== isolation"
req POST /users "" '{"email":"other@consent.co.za","full_name":"Dr Other","password":"another good password"}'
req POST /auth/login "" '{"email":"other@consent.co.za","password":"another good password"}' "$J/other"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Other Clinic","slug":"other-consent-clinic"}'; Q=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$Q\"}" "$J/other"; O=$(j .access_token)
req GET /persons/$PERSON1/consent "$O"
check "other practice can't list this person's consent history -> 404" 404 $CODE
req POST /persons/$PERSON1/consent "$O" '{"consent_type":"processing","status":"given"}'
check "other practice can't record consent for this person either -> 404" 404 $CODE

summary
