#!/usr/bin/env bash
# Clinical module e2e: starting, completing and cancelling encounters,
# debtor-per-visit account creation, consultation notes (autosave, signing,
# locking, addenda, templates), vitals (BMI, out-of-range flags, trend),
# allergies, chronic conditions, diagnoses (primary, PMB, unknown codes),
# prescriptions (allergy warnings, repeat chronic medicines), permission
# gating and tenant isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$@" <<<"$BODY"; }

# multipart upload -> sets CODE, BODY (like req(), but req() only does JSON).
upload() { # path token doc_type encounter_id file_path content_type
  local p=$1 t=$2 doc_type=$3 encounter_id=$4 file=$5 ctype=$6
  local args=(-s -o "$J/body" -w '%{http_code}' -X POST "$B$p" -H "authorization: Bearer $t"
    --form-string "doc_type=$doc_type")
  [[ -n $encounter_id ]] && args+=(--form-string "encounter_id=$encounter_id")
  args+=(-F "file=@$file;type=$ctype")
  CODE=$(curl "${args[@]}"); BODY=$(cat "$J/body")
}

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

echo "== recent encounters (the dashboard's past-consultations list)"
req GET /encounters "$T"
check "recent lists the completed one" 1 "$(jq length <<<"$BODY")"
check "it's the one we completed" "$ENC" "$(j '.[0].id')"
check "unbilled" not_billed "$(j '.[0].billing.status')"
req GET /encounters "$REC"
check "patients.view is enough to see it too" 1 "$(jq length <<<"$BODY")"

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

echo "== diagnoses"
$PSQL -q -c "INSERT INTO icd10_codes (code, description, valid_as_primary) VALUES ('Y40.0', 'Adverse effect of penicillins', false) ON CONFLICT DO NOTHING"
$PSQL -q -c "INSERT INTO icd10_codes (code, description, sex, min_age_years, max_age_years) VALUES ('O80', 'Single spontaneous delivery', 'female', 12, 55) ON CONFLICT DO NOTHING"

req POST /encounters/$ENC4/complete "$T"
check "visit 4 completed, freeing the patient up for one more" completed "$(j .status)"
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC5=$(j .id)
req POST /encounters/$ENC5/diagnoses "$T" '{"icd10_code":"j069"}'
check "diagnosis added, code normalised" J06.9 "$(j .icd10_code)"
DIAG1=$(j .id)
check "not primary by default" false "$(j .is_primary)"
check "valid_as_primary carried from icd10_codes" true "$(j .valid_as_primary)"
check "pmb false (no authoritative list loaded)" false "$(j .is_pmb)"

req POST /encounters/$ENC5/diagnoses "$T" '{"icd10_code":"j069"}'
check "the same diagnosis twice on one visit -> 409" 409 $CODE
req POST /encounters/$ENC5/diagnoses "$T" '{"icd10_code":"z999"}'
check "unknown ICD-10 code -> 422" 422 $CODE

req POST /encounters/$ENC5/diagnoses "$T" '{"icd10_code":"Y40.0"}'
DIAG2=$(j .id)
check "a code not valid as primary is still just recorded, not rejected" false "$(j .valid_as_primary)"
req POST /encounters/$ENC5/diagnoses "$T" '{"icd10_code":"O80"}'
DIAG3=$(j .id)
check "sex-limited code carries its sex" female "$(j .sex)"
check "age-limited code carries its range" "12 55" "$(j '"\(.min_age_years) \(.max_age_years)"')"

req POST /diagnoses/$DIAG2/primary "$T"
check "second diagnosis set primary" true "$(j .is_primary)"
req GET /encounters/$ENC5/diagnoses "$T"
check "three diagnoses, primary first" "$DIAG2" "$(j '.[0].id')"
check "only one primary" 1 "$(jq '[.[] | select(.is_primary)] | length' <<<"$BODY")"

req DELETE /diagnoses/$DIAG1 "$T"
check "diagnosis removed" 204 $CODE
req GET /encounters/$ENC5/diagnoses "$T"
check "two diagnoses left" 2 "$(jq length <<<"$BODY")"
req DELETE /diagnoses/$(uuidgen) "$T"
check "removing an unknown diagnosis -> 404" 404 $CODE

echo "== prescriptions"
$PSQL -q -c "INSERT INTO nappi_codes (code, description) VALUES ('716541001', 'PARACETAMOL 500MG TAB') ON CONFLICT DO NOTHING"
$PSQL -q -c "INSERT INTO nappi_codes (code, description) VALUES ('123456001', 'AMOXICILLIN 500MG CAP (A PENICILLIN)') ON CONFLICT DO NOTHING"

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Lindiwe","last_name":"Script"}}}],"guarantor":{"patient":0}}'
PRES_PAT=$(j '.patients[0].patient_id'); PRES_PERSON=$(j '.patients[0].person_id')
req POST /persons/$PRES_PERSON/allergies "$T" '{"substance":"Penicillin","severity":"severe"}'
req POST /patients/$PRES_PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC6=$(j .id)

req GET /encounters/$ENC6/prescription "$T"
check "no prescription yet" null "$BODY"

req POST /encounters/$ENC6/prescription/items "$T" '{"nappi_code":"716541001","dose":"500mg","frequency":"TDS","duration":"5 days","quantity":15,"repeats":0}'
check "prescription item added" 201 $CODE
check "practice name shown" "Clinical Clinic" "$(j .practice.name)"
check "prescriber is the encounter's practitioner" "Dr Treater" "$(j .prescriber.name)"
check "one item so far" 1 "$(jq '.items | length' <<<"$BODY")"
check "no allergy warning for paracetamol" null "$(j '.items[0].allergy_warning')"

req POST /encounters/$ENC6/prescription/items "$T" '{"nappi_code":"123456001","dose":"500mg","frequency":"TDS","duration":"7 days","quantity":21,"repeats":1,"is_chronic":true}'
check "second item added" 201 $CODE
check "amoxicillin flagged against the recorded penicillin allergy" Penicillin "$(j '.items[1].allergy_warning')"
ITEM1=$(j '.items[0].id')

req POST /encounters/$ENC6/prescription/items "$T" '{"nappi_code":"000000000","dose":"x","frequency":"x","duration":"x","quantity":1}'
check "unknown NAPPI code -> 422" 422 $CODE

req DELETE /prescription-items/$ITEM1 "$T"
check "item removed" 204 $CODE
req GET /encounters/$ENC6/prescription "$T"
check "one item left" 1 "$(jq '.items | length' <<<"$BODY")"

req POST /encounters/$ENC6/complete "$T"
check "visit 6 completed, freeing the patient up for the next one" completed "$(j .status)"
req POST /patients/$PRES_PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
ENC7=$(j .id)
req POST /encounters/$ENC7/prescription/repeat-chronic "$T"
check "chronic item repeated onto the new visit" 1 "$(jq '.items | length' <<<"$BODY")"
check "repeated item is the chronic amoxicillin" 123456001 "$(j '.items[0].nappi_code')"
req POST /encounters/$ENC7/prescription/repeat-chronic "$T"
check "repeating twice doesn't duplicate it" 1 "$(jq '.items | length' <<<"$BODY")"

echo "== billing a visit"
req POST /encounters/$ENC5/complete "$T"
check "visit 5 completed, freeing the patient up for one more" completed "$(j .status)"

TARIFF_ID=$($PSQL -tAc "SELECT id FROM tariff_codes WHERE code_set = 'CCSA' AND code = '0190'")
req POST /appointment-types "$T" "{\"name\":\"Clinical Consult\",\"default_duration_mins\":30,\"color\":\"#3ee26c\",\"tariff_code_ids\":[\"$TARIFF_ID\"]}"
APPT_TYPE=$(j .id)

req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$APPT_TYPE\"}"
ENC8=$(j .id)
check "not billed yet" not_billed "$(j .billing.status)"
check "no billing id yet" null "$(j .billing.id)"

req GET /encounters/$ENC8 "$T"
check "the appointment type's tariff is pre-filled" "CCSA 0190" "$(j '.default_tariff_codes[0] | "\(.code_set) \(.code)"')"

req POST /encounters/$ENC8/diagnoses "$T" '{"icd10_code":"j069"}'
req GET /service-centres "$T"; ROOMS=$(j '.[0].id')

req POST /invoice-drafts "$REC" "{\"account_id\":\"$ACC\",\"encounter_id\":\"$ENC8\"}"
check "reception (no billing.manage) can't bill a visit -> 403" 403 $CODE

req POST /invoice-drafts "$T" "{\"account_id\":\"$ACC\",\"encounter_id\":\"$ENC8\",\"content\":{\"patient_id\":\"$PAT\",\"treating_provider_id\":\"$DOC\",\"service_centre_id\":\"$ROOMS\",\"lines\":[{\"tariff_code\":\"0190\",\"unit_price_cents\":52000,\"icd10_codes\":[\"J06.9\"]}]}}"
check "draft created from the visit" 201 $CODE
DRAFT=$(j .id)
check "draft carries the encounter back" "$ENC8" "$(j .encounter_id)"

req GET /encounters/$ENC8 "$T"
check "billing status is now draft" draft "$(j .billing.status)"
check "billing id is the draft" "$DRAFT" "$(j .billing.id)"

req POST /invoice-drafts "$T" "{\"account_id\":\"$ACC\",\"encounter_id\":\"$ENC8\",\"content\":{}}"
check "billing the same visit twice -> 409" 409 $CODE

req POST /invoice-drafts/$DRAFT/finalise "$T"
check "draft finalised into an invoice" 201 $CODE
INV=$(j .id)

req GET /encounters/$ENC8 "$T"
check "billing status is now invoiced" invoiced "$(j .billing.status)"
check "billing id is the invoice" "$INV" "$(j .billing.id)"

req GET /persons/$PERSON/encounters "$T"
check "the Visits tab shows it invoiced too" invoiced "$(j --arg id "$ENC8" '.[] | select(.id == $id) | .billing.status')"

echo "== referrals and sick notes"
req POST /letter-templates "$T" '{"name":"Specialist referral","kind":"referral","body":"Dear colleague, please see this patient regarding..."}'
check "referral template created" 201 $CODE
REFERRAL_TPL=$(j .id)
req POST /letter-templates "$T" '{"name":"Standard sick note","kind":"sick_note","body":"This is to certify that the patient was examined and found unfit for work/school."}'
SICK_TPL=$(j .id)

req GET "/letter-templates?kind=referral" "$T"
check "filtering by kind returns only that kind" 1 "$(jq 'length' <<<"$BODY")"

req POST /encounters/$ENC8/letters "$T" "{\"kind\":\"referral\",\"template_id\":\"$REFERRAL_TPL\",\"body\":\"Dear colleague, please see this patient regarding recurring headaches.\"}"
check "referral letter created" 201 $CODE
REFERRAL=$(j .id)
check "the practice is filled from the visit" "Clinical Clinic" "$(j .practice.name)"
check "the practitioner is filled from the visit" "Dr Treater" "$(j .practitioner.name)"
check "the patient is filled from the visit" "Thabo Visit" "$(j '"\(.patient.first_name) \(.patient.last_name)"')"

req POST /encounters/$ENC8/letters "$T" '{"kind":"sick_note","body":"Unfit for work."}'
check "a sick note needs leave dates" 422 $CODE

req POST /encounters/$ENC8/letters "$T" '{"kind":"sick_note","body":"Unfit for work.","sick_from":"2026-01-05","sick_to":"2026-01-01"}'
check "the last day can't be before the first" 422 $CODE

req POST /encounters/$ENC8/letters "$T" "{\"kind\":\"sick_note\",\"template_id\":\"$SICK_TPL\",\"body\":\"Unfit for work from the examination date.\",\"sick_from\":\"2026-01-01\",\"sick_to\":\"2026-01-05\"}"
check "sick note created" 201 $CODE
SICKNOTE=$(j .id)
check "the leave period is recorded" "2026-01-01 2026-01-05" "$(j '"\(.sick_from) \(.sick_to)"')"

req POST /encounters/$ENC8/letters "$T" "{\"kind\":\"referral\",\"template_id\":\"$SICK_TPL\",\"body\":\"Mismatched template.\"}"
check "a template for the other kind is rejected" 422 $CODE

req GET /encounters/$ENC8/letters "$T"
check "both letters show on the visit, newest first" "sick_note referral" "$(j '[.[].kind] | join(" ")')"

req GET /letters/$SICKNOTE "$T"
check "fetching a letter by id works" "$SICKNOTE" "$(j .id)"

req GET /persons/$PERSON/letters "$T"
check "both letters show on the patient too" 2 "$(jq 'length' <<<"$BODY")"

req POST /encounters/$ENC8/letters "$REC" '{"kind":"referral","body":"Trying without permission."}'
check "reception (no clinical_notes.write) can't generate a letter -> 403" 403 $CODE
req GET /encounters/$ENC8/letters "$REC"
check "reception (no clinical_notes.view) can't see letters -> 403" 403 $CODE

check "generating a letter is audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND action = 'letter.created' AND entity_id = '$REFERRAL'")"

echo "== documents on a visit"
printf '%%PDF-1.4\n%%fake lab result for e2e tests\n' > "$J/lab.pdf"

upload "/persons/$PERSON/documents" "$T" report "$ENC8" "$J/lab.pdf" "application/pdf"
check "a lab result can be tagged to the visit" 201 $CODE
LABDOC=$(j .id)
check "the encounter id is recorded" "$ENC8" "$(j .encounter_id)"

req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\"}"
OTHER_ENC=$(j .id)
upload "/persons/$PERSON/documents" "$T" report "$OTHER_ENC" "$J/lab.pdf" "application/pdf"
check "another visit's document can also be tagged" 201 $CODE

req GET /encounters/$ENC8/documents "$T"
check "only this visit's documents show" 1 "$(jq 'length' <<<"$BODY")"
check "it's the one we tagged" "$LABDOC" "$(j '.[0].id')"

req GET /persons/$PERSON/documents "$T"
check "both still show on the patient" 2 "$(jq 'length' <<<"$BODY")"

req GET /encounters/$ENC8/documents "$REC"
check "reception (no documents.view) can't see visit documents -> 403" 403 $CODE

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
req POST /encounters/$ENC5/diagnoses "$NURSE" '{"icd10_code":"J06.9"}'
check "nurse can't add a diagnosis -> 403" 403 $CODE
req POST /encounters/$ENC6/prescription/items "$NURSE" '{"nappi_code":"716541001","dose":"x","frequency":"x","duration":"x","quantity":1}'
check "nurse can't prescribe -> 403" 403 $CODE

req POST /roles "$T" '{"name":"Registrar","permissions":["patients.view","clinical_notes.view","clinical_notes.write"]}'; REGROLE=$(j .id)
req POST /users "" '{"email":"registrar@clinical.co.za","full_name":"Reg Istrar","password":"another good password"}'; REGUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$REGUSER', 'active', now())"
req PUT /members/$REGUSER/roles "$T" "{\"role_ids\":[\"$REGROLE\"]}"
req POST /auth/login "" "{\"email\":\"registrar@clinical.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/registrar"; REGISTRAR=$(j .access_token)

req POST /encounters/$ENC5/diagnoses "$REGISTRAR" '{"icd10_code":"j069"}'
check "a registrar who can write notes can also add a diagnosis" 201 $CODE
req POST /encounters/$ENC6/prescription/items "$REGISTRAR" '{"nappi_code":"716541001","dose":"x","frequency":"x","duration":"x","quantity":1}'
check "writing notes doesn't also grant prescribing -> 403" 403 $CODE

echo "== audit log"
VIEWS=$($PSQL -tA -c "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND action = 'clinical_note.viewed'")
check "note views are audited" true "$([ "$VIEWS" -ge 1 ] && echo true)"
LEAK=$($PSQL -tA -c "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND details::text ILIKE '%Cough for 3 days%'")
check "note content never appears in the audit log" 0 "$LEAK"
check "billing a visit is audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE tenant_id = '$P' AND action = 'encounter.billed' AND entity_id = '$ENC8'")"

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
req GET /encounters/$ENC5/diagnoses "$O"
check "another tenant can't see these diagnoses -> 404" 404 $CODE
req GET /encounters/$ENC6/prescription "$O"
check "another tenant can't see this prescription -> 404" 404 $CODE

summary
