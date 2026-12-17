#!/usr/bin/env bash
# Clinical module e2e: starting, completing and cancelling encounters,
# debtor-per-visit account creation, permission gating and tenant isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$@" <<<"$BODY"; }

echo "== setup"
req POST /users "" '{"email":"owner@clinical.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@clinical.co.za","password":"a very good password"}' "$J/owner"; T=$(j .access_token)
req POST /tenants "$T" '{"name":"Clinical Clinic","slug":"clinical-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
check "owner has encounters.manage" true "$(j '.permissions | any(.=="encounters.manage")')"

req POST /providers "$T" '{"kind":"practice","title":"Dr","last_name":"Treater"}'; DOC=$(j .id)
req POST /locations "$T" '{"name":"Main Branch"}'; LOC=$(j .id)

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Thabo","last_name":"Visit"}}}],"guarantor":{"patient":0}}'
ACC=$(j .id); PAT=$(j '.patients[0].patient_id'); PERSON=$(j '.patients[0].person_id')

echo "== permissions"
req POST /roles "$T" '{"name":"Reception","permissions":["patients.view"]}'; RECROLE=$(j .id)
req POST /users "" '{"email":"recep@clinical.co.za","full_name":"Front Desk","password":"another good password"}'; RECUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$RECUSER', 'active', now())"
req PUT /members/$RECUSER/roles "$T" "{\"role_ids\":[\"$RECROLE\"]}"
req POST /auth/login "" "{\"email\":\"recep@clinical.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rec"; REC=$(j .access_token)

req POST /patients/$PAT/encounters "$REC" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "reception can't start a consultation -> 403" 403 $CODE
req GET /persons/$PERSON/encounters "$REC"
check "reception can still see that a visit happened" 200 $CODE

echo "== start, duplicate, complete, re-complete"
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "consultation started" 201 $CODE
ENC=$(j .id)
check "starts open" open "$(j .status)"
check "practitioner name shown" "Dr Treater" "$(j .practitioner)"
check "patient on the encounter" "$PAT" "$(j .patient.patient_id)"
check "no end time yet" null "$(j .end_time)"

req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "can't start a second consultation while one is open -> 409" 409 $CODE
contains "explains why" "already has an open consultation" "$(j .error.message)"

req GET /encounters/$ENC "$T"
check "fetch by id" open "$(j .status)"

req GET /persons/$PERSON/encounters "$T"
check "visits tab lists it" 1 "$(jq length <<<"$BODY")"
check "newest first (only one so far)" "$ENC" "$(j '.[0].id')"

req POST /encounters/$ENC/complete "$T"
check "completed" completed "$(j .status)"
check "end time stamped" false "$(j '.end_time == null')"

req POST /encounters/$ENC/complete "$T"
check "completing twice -> 409" 409 $CODE
req POST /encounters/$ENC/cancel "$T"
check "can't cancel a completed consultation -> 409" 409 $CODE

echo "== cancel"
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC2=$(j .id)
req POST /encounters/$ENC2/cancel "$T"
check "cancelled" cancelled "$(j .status)"
req GET /persons/$PERSON/encounters "$T"
check "visits tab now has both, newest first" "$ENC2 $ENC" "$(j '[.[0].id, .[1].id] | join(" ")')"

echo "== debtor per visit"
req PATCH /tenants/current "$T" '{"file_mode":"debtor_per_visit"}'
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Palesa","last_name":"PerVisit"}}}],"guarantor":{"patient":0}}'
DPV_ACC1=$(j .id); DPV_PAT1=$(j '.patients[0].patient_id'); DPV_PERSON=$(j '.patients[0].person_id')

req POST /patients/$DPV_PAT1/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "first visit started" 201 $CODE
DPV_ENC1=$(j .id)
check "first visit's own account" "$DPV_ACC1" "$(j .patient.account_id)"
req POST /encounters/$DPV_ENC1/complete "$T"; check "first visit completed" completed "$(j .status)"

req POST /patients/$DPV_PAT1/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "second visit started from the same (now-closed) file" 201 $CODE
DPV_ENC2=$(j .id)
DPV_ACC2=$(j .patient.account_id)
check "second visit opened a fresh account" true "$([ "$DPV_ACC2" != "$DPV_ACC1" ] && echo true)"

req GET /persons/$DPV_PERSON/encounters "$T"
check "both visits show under the one person" 2 "$(jq length <<<"$BODY")"
req GET /persons/$DPV_PERSON/files "$T"
check "and so do their two accounts" 2 "$(jq length <<<"$BODY")"

echo "== validation"
req POST /patients/$(uuidgen)/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
check "unknown patient -> 404" 404 $CODE
req POST /patients/$DPV_PAT1/encounters "$T" "{\"practitioner_id\":\"$(uuidgen)\",\"location_id\":\"$LOC\"}"
check "unknown practitioner -> 404" 404 $CODE
req POST /locations "$T" '{"name":"Closing Down"}'; INACTIVE_LOC=$(j .id)
$PSQL -q -c "UPDATE locations SET is_active = false WHERE id = '$INACTIVE_LOC'"
req POST /patients/$DPV_PAT1/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$INACTIVE_LOC\"}"
check "inactive location -> 422" 422 $CODE

echo "== tenant isolation"
req POST /users "" '{"email":"other@clinical.co.za","full_name":"Dr Other","password":"a very good password"}'
req POST /auth/login "" '{"email":"other@clinical.co.za","password":"a very good password"}' "$J/o"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Other Clinical Clinic","slug":"other-clinical-clinic"}'; OP=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$OP\"}" "$J/o"; O=$(j .access_token)
req GET /encounters/$ENC "$O"
check "another tenant can't see this encounter -> 404" 404 $CODE

summary
