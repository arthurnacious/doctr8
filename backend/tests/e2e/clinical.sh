#!/usr/bin/env bash
# Clinical module e2e: starting, completing and cancelling encounters,
# debtor-per-visit account creation, consultation notes (autosave, signing,
# locking, addenda, templates), vitals (BMI, out-of-range flags, trend),
# allergies, chronic conditions, permission gating and tenant isolation.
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

echo "== notes: autosave, sign, lock, addendum"
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC3=$(j .id)
req GET /encounters/$ENC3/note "$T"
check "no note yet" null "$BODY"
req PUT /encounters/$ENC3/note "$T" '{"subjective":"Cough for 3 days","objective":"Chest clear","assessment":"URTI","plan":"Rest and fluids"}'
check "draft saved" 200 $CODE
NOTE_ID=$(j .id)
check "status draft" draft "$(j .status)"

req PUT /encounters/$ENC3/note "$T" '{"subjective":"Cough for 3 days, now improving","objective":"Chest clear","assessment":"URTI","plan":"Rest and fluids"}'
check "autosave updates the same note" "$NOTE_ID" "$(j .id)"
check "subjective updated" "Cough for 3 days, now improving" "$(j .subjective)"

req POST /encounters/$ENC3/note/sign "$T"
check "signed" signed "$(j .status)"
check "signed_at set" false "$(j '.signed_at == null')"
check "signed_by_name shown" "Dr Owner" "$(j .signed_by_name)"

req PUT /encounters/$ENC3/note "$T" '{"subjective":"trying to edit a signed note","objective":"x","assessment":"x","plan":"x"}'
check "editing a signed note -> 409" 409 $CODE
contains "explains why" "add an addendum" "$(j .error.message)"
req POST /encounters/$ENC3/note/sign "$T"
check "signing twice -> 409" 409 $CODE

req POST /encounters/$ENC3/note/addenda "$T" '{"body":"Patient called back: symptoms resolved."}'
check "addendum added" 201 $CODE
check "addendum author shown" "Dr Owner" "$(j .author_name)"
req GET /encounters/$ENC3/note/addenda "$T"
check "one addendum listed" 1 "$(jq length <<<"$BODY")"
check "addendum body" "Patient called back: symptoms resolved." "$(j '.[0].body')"

echo "== templates"
req POST /note-templates "$T" '{"name":"Follow-up","subjective":"Reports improvement","plan":"Continue current treatment"}'
check "template created" 201 $CODE
TPL=$(j .id)
req GET /note-templates "$T"
check "template listed" 1 "$(jq '[.[] | select(.name=="Follow-up")] | length' <<<"$BODY")"
req POST /note-templates "$T" '{"name":"follow-up"}'
check "duplicate template name (case-insensitive) -> 409" 409 $CODE

req POST /encounters/$ENC3/complete "$T"
check "visit 3 completed, freeing the patient up for a new one" completed "$(j .status)"
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC4=$(j .id)
req PUT /encounters/$ENC4/note "$T" "{\"template_id\":\"$TPL\",\"subjective\":\"Reports improvement\",\"plan\":\"Continue current treatment\"}"
check "note started from a template" "$TPL" "$(j .template_id)"

req PATCH /note-templates/$TPL "$T" '{"is_active":false}'
check "template deactivated" false "$(j .is_active)"
req PUT /encounters/$ENC4/note "$T" "{\"template_id\":\"$TPL\",\"subjective\":\"x\"}"
check "inactive template rejected -> 422" 422 $CODE

echo "== vitals"
req GET /encounters/$ENC3/vitals "$T"
check "no vitals yet" null "$BODY"
req PUT /encounters/$ENC3/vitals "$T" '{"systolic_bp":180,"diastolic_bp":70,"pulse_bpm":80,"temperature_celsius":36.8,"weight_kg":70.0,"height_cm":170.0,"oxygen_saturation_pct":98,"glucose_mmol_l":5.5}'
check "vitals recorded" 200 $CODE
check "bmi computed (70kg at 1.70m)" 24.2 "$(j .bmi)"
check "high systolic flagged" '["systolic_bp"]' "$(j -c .flags)"

req PUT /encounters/$ENC3/vitals "$T" '{"systolic_bp":110,"diastolic_bp":70,"pulse_bpm":80,"temperature_celsius":36.8,"weight_kg":70.0,"height_cm":170.0,"oxygen_saturation_pct":98,"glucose_mmol_l":5.5}'
check "vitals updated in place, nothing flagged now" '[]' "$(j -c .flags)"

req PUT /encounters/$ENC3/vitals "$T" '{"systolic_bp":900}'
check "an obviously mistyped reading is rejected -> 422" 422 $CODE

req GET /persons/$PERSON/vitals "$T"
check "trend has the one reading" 1 "$(jq length <<<"$BODY")"

echo "== allergies"
req GET /persons/$PERSON/allergies "$T"
check "no allergies yet" 0 "$(jq length <<<"$BODY")"
req POST /persons/$PERSON/allergies "$T" '{"substance":"Penicillin","severity":"severe","onset_date":"2020-01-01"}'
check "allergy recorded" 201 $CODE
ALLERGY=$(j .id)
req POST /persons/$PERSON/allergies "$T" '{"substance":"Peanuts","severity":"mild"}'
req GET /persons/$PERSON/allergies "$T"
check "two allergies, most severe first" "Penicillin Peanuts" "$(j '[.[].substance] | join(" ")')"

req PATCH /allergies/$ALLERGY "$T" '{"is_active":false}'
check "allergy removed (soft)" false "$(j .is_active)"
req GET /persons/$PERSON/allergies "$T"
check "removed allergy hidden by default" 1 "$(jq length <<<"$BODY")"
req GET "/persons/$PERSON/allergies?include_inactive=true" "$T"
check "shows again with include_inactive" 2 "$(jq length <<<"$BODY")"

echo "== chronic conditions"
req POST /persons/$PERSON/chronic-conditions "$T" '{"condition":"Type 2 diabetes","onset_date":"2015-06-01"}'
check "recorded with no severity required" 201 $CODE
COND=$(j .id)
check "severity null by default" null "$(j .severity)"
req PATCH /chronic-conditions/$COND "$T" '{"severity":"moderate"}'
check "severity set" moderate "$(j .severity)"
req PATCH /chronic-conditions/$COND "$T" '{"severity":null}'
check "severity explicitly cleared" null "$(j .severity)"

echo "== clinical permissions"
req GET /encounters/$ENC3/note "$REC"
check "reception (no clinical_notes.view) can't see the note -> 403" 403 $CODE
req GET /persons/$PERSON/allergies "$REC"
check "reception can't see allergies -> 403" 403 $CODE

req POST /roles "$T" '{"name":"Nurse","permissions":["patients.view","clinical_notes.view"]}'; NURSEROLE=$(j .id)
req POST /users "" '{"email":"nurse@clinical.co.za","full_name":"Nurse N","password":"another good password"}'; NURSEUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$NURSEUSER', 'active', now())"
req PUT /members/$NURSEUSER/roles "$T" "{\"role_ids\":[\"$NURSEROLE\"]}"
req POST /auth/login "" "{\"email\":\"nurse@clinical.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/nurse"; NURSE=$(j .access_token)

req GET /encounters/$ENC3/note "$NURSE"
check "nurse (view only) can see the note" 200 $CODE
req PUT /encounters/$ENC3/vitals "$NURSE" '{"pulse_bpm":80}'
check "nurse (view only) can't record vitals -> 403" 403 $CODE

echo "== audit log"
VIEWS=$($PSQL -tA -c "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND action = 'clinical_note.viewed'")
check "note views are audited" true "$([ "$VIEWS" -ge 1 ] && echo true)"
LEAK=$($PSQL -tA -c "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND details::text ILIKE '%Cough for 3 days%'")
check "note content never appears in the audit log" 0 "$LEAK"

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
req GET /encounters/$ENC3/note "$O"
check "another tenant can't see this note -> 404" 404 $CODE
req GET /persons/$PERSON/allergies "$O"
check "another tenant can't see this person's allergies -> 404" 404 $CODE

summary
