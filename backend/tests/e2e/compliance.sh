#!/usr/bin/env bash
# POPIA compliance e2e: access log (who viewed a patient's clinical
# record), data subject requests (correction, deletion, export), the
# processing restriction a deletion request raises, and retention
# settings/flags (the review job, never an automatic delete).
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

echo "== setup"
req POST /users "" '{"email":"owner@compliance.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@compliance.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Compliance Clinic","slug":"compliance-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
check "owner has the new compliance permissions" true \
  "$(j '.permissions | (any(.=="compliance.view_access_log") and any(.=="compliance.manage_data_requests") and any(.=="compliance.manage_retention"))')"

req POST /providers "$T" '{"kind":"practice","title":"Dr","last_name":"Treater"}'; DOC=$(j .id)
req POST /locations "$T" '{"name":"Main Branch"}'; LOC=$(j .id)
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Palesa","last_name":"Compliance"}}}],"guarantor":{"patient":0}}'
PAT=$(j '.patients[0].patient_id'); PERSON=$(j '.patients[0].person_id')

# A user with patients.view only — no compliance permissions at all.
req POST /roles "$T" '{"name":"Reception","permissions":["patients.view"]}'; RECROLE=$(j .id)
req POST /users "" '{"email":"recep@compliance.co.za","full_name":"Front Desk","password":"another good password"}'; RECUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$RECUSER', 'active', now())"
req PUT /members/$RECUSER/roles "$T" "{\"role_ids\":[\"$RECROLE\"]}"
req POST /auth/login "" "{\"email\":\"recep@compliance.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rec"; REC=$(j .access_token)

echo "== access log"
req GET /persons/$PERSON/encounters "$T"
check "viewing a person's encounters succeeds" 200 $CODE
req GET /persons/$PERSON/access-log "$T"
check "access-log succeeds for the owner" 200 $CODE
check "the view just made is in it" encounters.list_viewed "$(j '.[0].action')"
check "it names who viewed it" "Dr Owner" "$(j '.[0].actor_name')"

req GET /persons/$PERSON/access-log "$REC"
check "reception (no compliance.view_access_log) can't see it -> 403" 403 $CODE

echo "== correction request"
req POST /persons/$PERSON/data-requests "$T" '{"request_type":"correction","notes":"Surname is misspelled"}'
check "recording a correction request succeeds" 201 $CODE
DR1=$(j .id)
check "starts open" open "$(j .status)"

req POST /persons/$PERSON/data-requests "$REC" '{"request_type":"correction"}'
check "reception (no compliance.manage_data_requests) can't raise one -> 403" 403 $CODE

req PATCH /data-requests/$DR1 "$T" '{"status":"completed"}'
check "completing without a resolution note fails -> 422" 422 $CODE

req PATCH /data-requests/$DR1 "$T" '{"status":"in_progress"}'
check "moving to in_progress needs no note" 200 $CODE
check "resolved_at stays unset while in progress" null "$(j .resolved_at)"

req PATCH /data-requests/$DR1 "$T" '{"status":"completed","resolution":"Surname corrected on the file"}'
check "completing with a resolution note succeeds" 200 $CODE
check "status is now completed" completed "$(j .status)"
check "resolved_at is set" false "$([[ $(j .resolved_at) == null ]] && echo true || echo false)"

echo "== deletion request restricts processing"
req POST /persons/$PERSON/data-requests "$T" '{"request_type":"deletion","notes":"Patient asked to be forgotten"}'
check "recording a deletion request succeeds" 201 $CODE
check "restriction flag is set in the database" t \
  "$($PSQL -tAc "SELECT processing_restricted_at IS NOT NULL FROM persons WHERE id = '$PERSON'")"

req PUT /persons/$PERSON "$T" '{"first_name":"Palesa","last_name":"Compliance"}'
check "editing a restricted person's demographics is blocked -> 409" 409 $CODE

req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "starting a new encounter for a restricted person is blocked -> 409" 409 $CODE

req GET /persons/$PERSON/data-requests "$T"
check "both requests are listed" 2 "$(jq length <<<"$BODY")"

echo "== export"
curl -s -o "$J/export.zip" -w '%{http_code}' -X GET "$B/persons/$PERSON/export" \
  -H "authorization: Bearer $T" >"$J/export.code"
check "export succeeds" 200 "$(cat "$J/export.code")"
check "person.json is in the archive" "person.json" "$(unzip -l "$J/export.zip" | grep -o 'person\.json')"
check "clinical encounters are in the archive" "clinical/encounters.json" \
  "$(unzip -l "$J/export.zip" | grep -o 'clinical/encounters\.json')"
check "the person's name is actually inside the export" "Palesa" \
  "$(unzip -p "$J/export.zip" person.json | jq -r .first_name)"

req GET /persons/$PERSON/data-requests "$T"
check "the export itself is recorded, already completed" 3 "$(jq length <<<"$BODY")"
check "export entry needed no action to resolve" export \
  "$(jq -r '[.[] | select(.status=="completed" and .resolution==null)][0].request_type' <<<"$BODY")"

echo "== retention settings"
req GET /compliance/retention-settings "$T"
check "default retention is 72 months" 72 "$(j .retention_months)"
req GET /compliance/retention-settings "$REC"
check "reception can't see retention settings -> 403" 403 $CODE

req PATCH /compliance/retention-settings "$T" '{"retention_months":36}'
check "updating retention settings succeeds" 200 $CODE
check "new value stuck" 36 "$(j .retention_months)"
req PATCH /compliance/retention-settings "$T" '{"retention_months":0}'
check "zero is rejected -> 422" 422 $CODE

echo "== retention review job"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Sipho","last_name":"OldFile"}}}],"guarantor":{"patient":0}}'
PERSON_OLD=$(j '.patients[0].person_id')
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Naledi","last_name":"AlsoOld"}}}],"guarantor":{"patient":0}}'
PERSON_OLD2=$(j '.patients[0].person_id')
$PSQL -q -c "UPDATE persons SET created_at = now() - interval '40 months' WHERE id IN ('$PERSON_OLD', '$PERSON_OLD2')"

# Two ticks of RETENTION_REVIEW_TICK_SECS=2 (see tests/e2e/run.sh) is enough.
sleep 5

req GET /compliance/retention-flags "$T"
check "both old records are flagged for review" true \
  "$(jq --arg a "$PERSON_OLD" --arg b "$PERSON_OLD2" '[.[].person_id] | (index($a) != null and index($b) != null)' <<<"$BODY")"
FLAG1=$(jq -r --arg p "$PERSON_OLD" '[.[] | select(.person_id==$p)][0].id' <<<"$BODY")
FLAG2=$(jq -r --arg p "$PERSON_OLD2" '[.[] | select(.person_id==$p)][0].id' <<<"$BODY")

req PATCH /compliance/retention-flags/$FLAG1 "$T" '{"decision":"kept"}'
check "reviewing as kept succeeds" 200 $CODE
check "decision recorded" kept "$(j .decision)"

req GET /compliance/retention-flags "$T"
check "a reviewed flag drops off the pending list" false \
  "$(jq --arg a "$PERSON_OLD" '[.[].person_id] | index($a) != null' <<<"$BODY")"

req PATCH /compliance/retention-flags/$FLAG2 "$T" '{"decision":"deletion_requested"}'
check "reviewing as deletion_requested succeeds" 200 $CODE
check "it raised a real deletion request, not just a note" t \
  "$($PSQL -tAc "SELECT count(*) > 0 FROM data_subject_requests WHERE person_id = '$PERSON_OLD2' AND request_type = 'deletion'")"
check "processing is restricted for that person too" t \
  "$($PSQL -tAc "SELECT processing_restricted_at IS NOT NULL FROM persons WHERE id = '$PERSON_OLD2'")"

echo "== tenant isolation"
req POST /users "" '{"email":"owner2@compliance.co.za","full_name":"Dr Other","password":"a totally different password"}'
req POST /auth/login "" '{"email":"owner2@compliance.co.za","password":"a totally different password"}' "$J/owner2"
T2=$(j .access_token)
req POST /tenants "$T2" '{"name":"Other Compliance Clinic","slug":"other-compliance-clinic"}'; P2=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P2\"}" "$J/owner2"; T2=$(j .access_token)

req GET /persons/$PERSON/access-log "$T2"
check "another tenant can't see this person's access log -> 404" 404 $CODE
req POST /persons/$PERSON/data-requests "$T2" '{"request_type":"correction"}'
check "another tenant can't raise a data request for this person -> 404" 404 $CODE
req GET /persons/$PERSON/export "$T2"
check "another tenant can't export this person's data -> 404" 404 $CODE
req GET /compliance/retention-flags "$T2"
check "another tenant's retention flags are empty — the job is per-tenant" 0 "$(jq length <<<"$BODY")"

echo "== audit log carries no personal information"
check "data_request details never carry the free-text note" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action LIKE 'data_request.%' AND details::text ~* 'misspelled|forgotten|corrected'")"

summary
