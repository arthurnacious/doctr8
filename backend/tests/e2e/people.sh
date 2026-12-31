#!/usr/bin/env bash
# People module e2e: persons, medical aid, accounts, patients, file modes,
# database trigger backstop, search and tenant isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

echo "== setup"
req POST /users "" '{"email":"owner@clinic.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@clinic.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Clinic P","slug":"clinic-p"}'; P=$(j .id)
check "new practice defaults to patient_per_file" patient_per_file "$(j .file_mode)"
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
check "owner has patient + account permissions" 4 "$(jq '[.permissions[] | select(startswith("patients.") or startswith("accounts."))] | length' <<<"$BODY")"

# Global reference data is maintained by doctr8, not practices: seed as superuser.
read -r SCHEME PLAN OTHER_PLAN < <($PSQL -tA -F' ' -c "
  WITH s AS (INSERT INTO medical_schemes (name, code) VALUES ('Test Health', 'TH') RETURNING id),
       o AS (INSERT INTO medical_schemes (name) VALUES ('Other Med') RETURNING id),
       p AS (INSERT INTO medical_scheme_plans (scheme_id, name) SELECT id, 'Classic' FROM s RETURNING id),
       q AS (INSERT INTO medical_scheme_plans (scheme_id, name) SELECT id, 'Basic' FROM o RETURNING id)
  SELECT (SELECT id FROM s), (SELECT id FROM p), (SELECT id FROM q)")
req GET /medical-schemes "$T"; check "scheme catalogue" 2 "$(jq length <<<"$BODY")"
check "plans nested under scheme" Classic "$(jq -r '.[] | select(.name=="Test Health") | .plans[0].name' <<<"$BODY")"

echo "== patient per file"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Thandi","last_name":"Nkosi","id_number":"900215 0123 088","mobile":"082 555 1234"}}}],"guarantor":{"patient":0}}'
check "private file opened" 201 $CODE
ACC1=$(j .id); PERSON1=$(j '.patients[0].person_id')
check "account number 1" 1 "$(j .account_no)"
check "account stamped patient_per_file" patient_per_file "$(j .file_mode)"
check "self-paying patient is 00" 00 "$(j '.patients[0].dependant_code')"
check "private account has no medical aid" null "$(j .medical_aid)"
req GET /persons/$PERSON1 "$T"
check "DOB derived from SA ID" 1990-02-15 "$(j .date_of_birth)"
check "ID number normalised" 9002150123088 "$(j .id_number)"
check "mobile normalised" 0825551234 "$(j .mobile)"

# POPIA — field-level encryption (docs/SECURITY-REVIEW.md): the ID number
# must never sit in the database as plain text, not even readable to
# someone with raw SQL access to this row.
RAW_ID=$($PSQL -tA -c "SELECT encode(id_number_enc, 'hex') FROM persons WHERE id = '$PERSON1'")
check "ciphertext column is populated" not-empty "$([[ -n $RAW_ID ]] && echo not-empty || echo empty)"
# 9002150123088 in ASCII hex — must not appear anywhere in the ciphertext.
check "id_number is not stored in plain text" absent \
  "$([[ "$RAW_ID" == *39303032313530313233303838* ]] && echo found || echo absent)"
HAS_PLAINTEXT_COL=$($PSQL -tA -c "SELECT count(*) FROM information_schema.columns WHERE table_name = 'persons' AND column_name = 'id_number'")
check "no plain-text id_number column exists at all" 0 "$HAS_PLAINTEXT_COL"
req POST /persons "$T" '{"first_name":"Dup","last_name":"Licate","id_number":"9002150123088"}'
check "same ID number twice -> 409" 409 $CODE
req POST /persons "$T" '{"first_name":"Bad","last_name":"Id","id_number":"9002150123089"}'
check "bad SA ID check digit -> 422" 422 $CODE
contains "error doesn't echo the ID number" "check digit" "$(j .error.message)"
req POST /persons "$T" '{"first_name":"Bad","last_name":"Dob","id_number":"9002150123088","date_of_birth":"1991-01-01"}'
check "DOB contradicting SA ID -> 422" 422 $CODE

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Lwazi","last_name":"Nkosi","date_of_birth":"2015-06-01"}}}],"guarantor":{"existing":"'$PERSON1'"}}'
check "child on private file, parent pays" 201 $CODE
check "non-principal on private account gets 01" 01 "$(j '.patients[0].dependant_code')"
check "guarantor is the parent" "$PERSON1" "$(j .guarantor.id)"

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"A","last_name":"One"}}},{"person":{"new":{"first_name":"B","last_name":"Two"}}}],"guarantor":{"patient":0}}'
check "two patients in patient_per_file -> 409" 409 $CODE
req POST /persons "$T" '{"first_name":"Extra","last_name":"Person"}'; EXTRA=$(j .id)
req POST /accounts/$ACC1/patients "$T" '{"person_id":"'$EXTRA'"}'
check "adding a second patient to a per-file account -> 409" 409 $CODE

echo "== medical aid"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Sipho","last_name":"Dlamini","id_number":"8507045000086"}}}],"guarantor":{"patient":0},"medical_aid":{"new":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":" ab 123 ","main_member":{"patient":0}}}}'
check "medical aid file opened" 201 $CODE
ACC_MA=$(j .id); SIPHO=$(j '.patients[0].person_id'); MEMBERSHIP=$(j .medical_aid.membership_id)
check "membership number normalised" AB123 "$(j .medical_aid.membership_number)"
check "main member is 00" 00 "$(j '.patients[0].dependant_code')"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Kid","last_name":"Dlamini"}}}],"guarantor":{"existing":"'$SIPHO'"},"medical_aid":{"existing":"'$MEMBERSHIP'"}}'
check "medical aid dependant without code -> 422" 422 $CODE
contains "asks for the code on the card" "membership card" "$(j .error.message)"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Kid","last_name":"Dlamini"}},"dependant_code":"00"}],"guarantor":{"existing":"'$SIPHO'"},"medical_aid":{"existing":"'$MEMBERSHIP'"}}'
check "00 for a non-main-member -> 422" 422 $CODE
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Kid","last_name":"Dlamini"}},"dependant_code":"02"}],"guarantor":{"existing":"'$SIPHO'"},"medical_aid":{"existing":"'$MEMBERSHIP'"}}'
check "dependant gets own per-file account on parent's medical aid" 201 $CODE
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"X","last_name":"Y"}}}],"guarantor":{"patient":0},"medical_aid":{"new":{"scheme_id":"'$SCHEME'","plan_id":"'$OTHER_PLAN'","membership_number":"Z1","main_member":"guarantor"}}}'
check "plan from another scheme -> 422" 422 $CODE
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"X","last_name":"Y"}}}],"guarantor":{"patient":0},"medical_aid":{"new":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"AB 123","main_member":"guarantor"}}}'
check "same membership number twice -> 409" 409 $CODE
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"X","last_name":"Y"}}}],"guarantor":{"patient":3}}'
check "guarantor index out of range -> 422" 422 $CODE
NPERSONS_BEFORE=$($PSQL -tAc "SELECT count(*) FROM persons")
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Rolled","last_name":"Back"}}},{"person":{"new":{"first_name":"Also","last_name":"Gone"}}}],"guarantor":{"patient":0}}'
check "failed file creates nothing (transaction rolled back)" "$NPERSONS_BEFORE" "$($PSQL -tAc "SELECT count(*) FROM persons")"

echo "== family per file"
req PATCH /tenants/current "$T" '{"file_mode":"family_per_file"}'
check "practice switches to family_per_file" family_per_file "$(j .file_mode)"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Naledi","last_name":"Mokoena","id_number":"8001015009087"}}},{"person":{"new":{"first_name":"Tumi","last_name":"Mokoena","id_number":"1203105000086"}},"dependant_code":"01"}],"guarantor":{"patient":0},"medical_aid":{"new":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"FAM-1","main_member":{"patient":0}}}}'
check "family file with main member + dependant" 201 $CODE
ACC_FAM=$(j .id)
check "family file has 2 patients" "00,01" "$(jq -r '[.patients[].dependant_code] | join(",")' <<<"$BODY")"
check "account stamped family_per_file" family_per_file "$(j .file_mode)"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Only","last_name":"Child"}},"dependant_code":"01"}],"guarantor":{"new":{"first_name":"Absent","last_name":"Parent"}}}'
check "family file without a 00 patient -> 422" 422 $CODE
req POST /accounts/$ACC_FAM/patients "$T" '{"person_id":"'$EXTRA'","dependant_code":"02"}'
check "add dependant to family file" 3 "$(j '.patients | length')"
req POST /accounts/$ACC_FAM/patients "$T" '{"person_id":"'$PERSON1'","dependant_code":"02"}'
check "duplicate dependant code -> 422" 422 $CODE
req POST /accounts/$ACC_FAM/patients "$T" '{"person":{"first_name":"Zola","last_name":"Inline","date_of_birth":"2019-03-04"},"dependant_code":"03"}'
check "add a new person as a dependant in one step" 201 $CODE
check "new dependant is on the file" Zola "$(j '.patients[] | select(.dependant_code=="03") | .first_name')"
req POST /accounts/$ACC_FAM/patients "$T" '{"person":{"first_name":"","last_name":"Inline"},"dependant_code":"04"}'
check "invalid new dependant -> 422" 422 $CODE
contains "error names the person field" "person: " "$(j .error.message)"
req POST /accounts/$ACC_FAM/patients "$T" '{"person_id":"'$EXTRA'","person":{"first_name":"A","last_name":"B"}}'
check "person_id and person together -> 422" 422 $CODE
NPERSONS_BEFORE=$($PSQL -tAc "SELECT count(*) FROM persons")
req POST /accounts/$ACC1/patients "$T" '{"person":{"first_name":"Orphan","last_name":"Never"}}'
check "new person on a per-file account -> 409" 409 $CODE
check "rejected add leaves no orphan person" "$NPERSONS_BEFORE" "$($PSQL -tAc "SELECT count(*) FROM persons")"
req POST /accounts/$ACC1/patients "$T" '{"person_id":"'$EXTRA'"}'
check "old per-file account keeps its rules after mode change -> 409" 409 $CODE
req GET /accounts/$ACC1 "$T"; check "old account still patient_per_file" patient_per_file "$(j .file_mode)"
req GET /accounts/$ACC_FAM "$T"; FAM_KID=$(jq -r '.patients[] | select(.dependant_code=="01") | .patient_id' <<<"$BODY")
req PATCH /patients/$FAM_KID "$T" '{"dependant_code":"00"}'
check "moving a dependant to 00 -> 422" 422 $CODE
req PATCH /patients/$FAM_KID "$T" '{"dependant_code":"05"}'
check "renumber dependant" 05 "$(j .dependant_code)"

echo "== new debtor per visit"
req PATCH /tenants/current "$T" '{"file_mode":"debtor_per_visit"}'
req POST /patient-files "$T" '{"patients":[{"person":{"existing":"'$PERSON1'"}}],"guarantor":{"patient":0}}'
check "returning patient gets a new account for the visit" 201 $CODE
ACC_VISIT=$(j .id)
check "visit account stamped debtor_per_visit" debtor_per_visit "$(j .file_mode)"
req GET /persons/$PERSON1/files "$T"
check "person now has 2 files (+1 as guarantor-only not counted)" 2 "$(jq length <<<"$BODY")"
req POST /accounts/$ACC_VISIT/patients "$T" '{"person_id":"'$EXTRA'"}'
check "can't add patients to a per-visit account -> 409" 409 $CODE
contains "explains why" "new account for each visit" "$(j .error.message)"

echo "== account changes"
req PATCH /accounts/$ACC_MA "$T" '{"membership_id":null}'
check "dropping medical aid keeps 00 (main member is also guarantor)" 200 $CODE
check "account now private" null "$(j .medical_aid)"
req PATCH /accounts/$ACC_MA "$T" '{"new_membership":{"scheme_id":"'$SCHEME'","plan_id":"'$OTHER_PLAN'","membership_number":"NM-1"}}'
check "new membership with another scheme's plan -> 422" 422 $CODE
req PATCH /accounts/$ACC_MA "$T" '{"new_membership":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"nm 1"},"membership_id":null}'
check "new_membership with membership_id -> 422" 422 $CODE
req PATCH /accounts/$ACC_MA "$T" '{"new_membership":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"nm 1"}}'
check "put a private file on a new medical aid in one step" 200 $CODE
check "new membership number" NM1 "$(j .medical_aid.membership_number)"
check "main member is the file's 00 patient" "$SIPHO" "$(j .medical_aid.main_member_person_id)"
req PATCH /accounts/$ACC_FAM "$T" '{"guarantor_person_id":"'$EXTRA'","membership_id":null}'
check "making family file private with a different guarantor breaks 00 -> 422" 422 $CODE
req PATCH /accounts/$ACC1 "$T" '{"status":"closed"}'; check "close account" closed "$(j .status)"

echo "== medical aid history"
req GET /accounts/$ACC_MA/membership-history "$T"
check "two periods recorded: NM-1 current, AB123 closed" 2 "$(jq length <<<"$BODY")"
check "newest first, current has no end date" null "$(jq -r '.[0].valid_to' <<<"$BODY")"
check "current period is NM-1" NM1 "$(jq -r '.[0].membership_number' <<<"$BODY")"
check "earlier period (AB123) is closed" AB123 "$(jq -r '.[1].membership_number' <<<"$BODY")"
check "closed period has an end date" false "$(jq -r '.[1].valid_to == null' <<<"$BODY")"

req PATCH /accounts/$ACC_MA "$T" '{"new_membership":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"too-early"},"effective_date":"2000-01-01"}'
check "effective_date before the current period's start -> 422" 422 $CODE
contains "explains why" "before the current one" "$(j .error.message)"

TODAY=$($PSQL -tAc "SELECT CURRENT_DATE")
req PATCH /accounts/$ACC_MA "$T" '{"new_membership":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"nm-2"},"effective_date":"'$TODAY'"}'
check "medical aid changed again, effective today" 200 $CODE
NM2_ID=$(j .medical_aid.membership_id)
req GET /accounts/$ACC_MA/membership-history "$T"
check "now three periods" 3 "$(jq length <<<"$BODY")"
check "NM-1 is now closed too" 1 "$(jq -r '[.[] | select(.membership_number=="NM1" and .valid_to != null)] | length' <<<"$BODY")"
check "NM-2 is the current one" NM-2 "$(jq -r '.[0].membership_number' <<<"$BODY")"

req PATCH /medical-aid-memberships/$NM2_ID "$T" '{"plan_id":"'$PLAN'","membership_number":"NM-2-fixed"}'
check "editing the current membership in place" 200 $CODE
req GET /accounts/$ACC_MA/membership-history "$T"
check "still three periods: an in-place edit isn't a new period" 3 "$(jq length <<<"$BODY")"
check "in-place edit shows on the current period" NM-2-FIXED "$(jq -r '.[0].membership_number' <<<"$BODY")"

check "audit log: three medical aid changes recorded for this account" 3 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='membership.changed' AND entity_id='$ACC_MA'")"
check "audit log: one in-place edit recorded" 1 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='membership.edited' AND entity_id='$NM2_ID'")"
check "audit details carry ids, not personal information" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE details::text ~* 'Sipho|Dlamini|Nkosi'")"

echo "== moving patients"
req PATCH /tenants/current "$T" '{"file_mode":"family_per_file"}'
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Parent","last_name":"Move"}}},{"person":{"new":{"first_name":"Kiddo","last_name":"Move"}},"dependant_code":"01"}],"guarantor":{"patient":0}}'
MOVE_SRC=$(j .id)
KIDDO_PATIENT=$(jq -r '.patients[] | select(.dependant_code=="01") | .patient_id' <<<"$BODY")
KIDDO_PERSON=$(jq -r '.patients[] | select(.dependant_code=="01") | .person_id' <<<"$BODY")
PARENT_PATIENT=$(jq -r '.patients[] | select(.dependant_code=="00") | .patient_id' <<<"$BODY")

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Other","last_name":"Parent"}}}],"guarantor":{"patient":0},"medical_aid":{"new":{"scheme_id":"'$SCHEME'","plan_id":"'$PLAN'","membership_number":"MOVE-1","main_member":{"patient":0}}}}'
MOVE_DST=$(j .id)

req PUT /patients/$KIDDO_PATIENT/move "$T" '{"target_account_id":"'$MOVE_SRC'"}'
check "moving to the same file -> 422" 422 $CODE
req PUT /patients/$PARENT_PATIENT/move "$T" '{"target_account_id":"'$MOVE_DST'"}'
check "can't move the file's principal -> 422" 422 $CODE
contains "explains why" "principal can't be moved" "$(j .error.message)"

req PUT /patients/$KIDDO_PATIENT/move "$T" '{"target_account_id":"'$MOVE_DST'","dependant_code":"01"}'
check "move a dependant to another existing file" 200 $CODE
check "moved patient now on the new account" "$MOVE_DST" "$(j .account_id)"
check "new dependant code applied" 01 "$(j .dependant_code)"

req GET /accounts/$MOVE_SRC "$T"
check "old file keeps the moved patient's row (nothing deleted)" 2 "$(j '.patients | length')"
check "the old row is now inactive" inactive "$(jq -r '.patients[] | select(.person_id=="'$KIDDO_PERSON'") | .status' <<<"$BODY")"

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Teen1","last_name":"Move"}}},{"person":{"new":{"first_name":"Teen2","last_name":"Move"}},"dependant_code":"01"}],"guarantor":{"patient":0}}'
TEEN2_PATIENT=$(jq -r '.patients[] | select(.dependant_code=="01") | .patient_id' <<<"$BODY")
req PUT /patients/$TEEN2_PATIENT/move "$T" '{"new_file":true}'
check "spin off a new file for an adult dependant" 200 $CODE
TEEN2_NEW_ACCOUNT=$(j .account_id)
check "they are 00 on their own new file" 00 "$(j .dependant_code)"
req GET /accounts/$TEEN2_NEW_ACCOUNT "$T"
check "new file is private" null "$(j .medical_aid)"
check "new file has exactly one patient" 1 "$(j '.patients | length')"
req PUT /patients/$TEEN2_PATIENT/move "$T" '{"target_account_id":"'$TEEN2_NEW_ACCOUNT'","dependant_code":"02"}'
check "moving the stale (inactive) row again -> 422 (they're already on that file)" 422 $CODE

check "audit log recorded both moves" 2 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='patient.moved'")"

echo "== changing guarantor and main member"
req PATCH /tenants/current "$T" '{"file_mode":"patient_per_file"}'
req POST /persons "$T" '{"first_name":"Original","last_name":"Payer"}'; ORIG_PAYER=$(j .id)
req POST /persons "$T" '{"first_name":"New","last_name":"Payer"}'; NEW_PAYER=$(j .id)
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Solo","last_name":"Patient"}}}],"guarantor":{"existing":"'$ORIG_PAYER'"}}'
GUARANTOR_ACC=$(j .id)
req PATCH /accounts/$GUARANTOR_ACC "$T" '{"guarantor_person_id":"'$NEW_PAYER'"}'
check "guarantor changed to a different third party" 200 $CODE
check "new guarantor reflected" "$NEW_PAYER" "$(j .guarantor.id)"

req PUT /accounts/$MOVE_DST/main-member "$T" '{"person_id":"'$KIDDO_PERSON'"}'
check "promote a dependant to main member (swaps codes with the current one)" 200 $CODE
check "new main member is 00" 00 "$(jq -r '.patients[] | select(.person_id=="'$KIDDO_PERSON'") | .dependant_code' <<<"$BODY")"
OTHER_PARENT=$(jq -r '.patients[] | select(.person_id!="'$KIDDO_PERSON'") | .person_id' <<<"$BODY")
check "the old main member took the vacated code" 01 "$(jq -r '.patients[] | select(.person_id=="'$OTHER_PARENT'") | .dependant_code' <<<"$BODY")"
check "membership's main member updated too" "$KIDDO_PERSON" "$(j .medical_aid.main_member_person_id)"
req PUT /accounts/$MOVE_DST/main-member "$T" '{"person_id":"'$KIDDO_PERSON'"}'
check "promoting the current main member again -> 422" 422 $CODE
NOBODY=$($PSQL -tAc "SELECT gen_random_uuid()")
req PUT /accounts/$MOVE_DST/main-member "$T" '{"person_id":"'$NOBODY'"}'
check "promoting someone not on the file -> 422" 422 $CODE
req PUT /accounts/$GUARANTOR_ACC/main-member "$T" '{"person_id":"'$NEW_PAYER'"}'
check "a private file has no main member to change -> 422" 422 $CODE

check "audit log recorded the main member change" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='membership.main_member_changed'")"
check "audit details carry ids, not personal information" 0 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action IN ('patient.moved','membership.main_member_changed') AND details::text ~* 'Move|Parent|Teen|Payer'")"

req PATCH /tenants/current "$T" '{"file_mode":"debtor_per_visit"}'

echo "== database backstop (bypassing the API)"
out=$($PSQL -c "INSERT INTO patients (tenant_id, person_id, account_id, dependant_code) VALUES ('$P', '$EXTRA', '$ACC1', '07')" 2>&1)
contains "trigger: 2nd patient on per-file account" "exactly one patient" "$out"
out=$($PSQL -c "UPDATE patients SET dependant_code = '09' WHERE account_id = '$ACC_FAM' AND dependant_code = '00'" 2>&1)
contains "trigger: principal must stay 00" "principal member must have dependant code 00" "$out"
out=$($PSQL -c "INSERT INTO patients (tenant_id, person_id, account_id, dependant_code) VALUES ('$P', '$SIPHO', '$ACC_FAM', '00')" 2>&1)
contains "unique: second 00 on family file" "patients_dependant_code_uq" "$out"
out=$($PSQL -c "UPDATE accounts SET file_mode = 'family_per_file' WHERE id = '$ACC1'" 2>&1)
contains "trigger: file mode immutable" "file mode cannot be changed" "$out"
out=$($PSQL -c "BEGIN; INSERT INTO account_counters VALUES ('$P', 999) ON CONFLICT (tenant_id) DO UPDATE SET last_account_no = 999;
  INSERT INTO accounts (tenant_id, account_no, file_mode, guarantor_person_id) VALUES ('$P', 999, 'x', '$PERSON1'); COMMIT;" 2>&1)
contains "trigger: account with no patients can't commit" "exactly one patient" "$out"
out=$($PSQL -c "SET ROLE doctr8_app; SELECT set_config('app.tenant_id', '$P', false); UPDATE accounts SET account_no = 5000 WHERE id = '$ACC1'" 2>&1)
contains "grant: app can't rewrite account numbers" "permission denied" "$out"
out=$($PSQL -c "SET ROLE doctr8_app; DELETE FROM persons WHERE id = '$PERSON1'" 2>&1)
contains "grant: app can't delete persons" "permission denied" "$out"

echo "== search"
req POST /persons/search "$T" '{"query":"nkosi"}'; check "surname search" 2 "$(jq length <<<"$BODY")"
req POST /persons/search "$T" '{"query":"Nkosi Th"}'; check "surname + first name" Thandi "$(jq -r '.[0].first_name' <<<"$BODY")"
req POST /persons/search "$T" '{"query":"thandi nkosi"}'; check "first name + surname" 1 "$(jq length <<<"$BODY")"
req POST /persons/search "$T" '{"query":"900215 0123 088"}'; check "search by SA ID" "$PERSON1" "$(jq -r '.[0].id' <<<"$BODY")"
req POST /persons/search "$T" '{"query":"01"}'; check "search by account number" "$PERSON1" "$(jq -r '.[0].id' <<<"$BODY")"
check "search results omit ID numbers" null "$(jq -r '.[0].id_number' <<<"$BODY")"
req POST /persons/search "$T" '{"query":"%_"}'; check "LIKE wildcards are literal" 0 "$(jq length <<<"$BODY")"

echo "== patient file events (WebSocket)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
"$ROOT/target/debug/examples/ws_probe" "${B/http:/ws:}/ws" "$T" > "$J/ws_people" 2>/dev/null & PROBE=$!
for _ in $(seq 50); do [[ -s $J/ws_people ]] && break; sleep 0.1; done
req GET /persons/$PERSON1 "$T"
req PUT /persons/$PERSON1 "$T" "$(jq -c '{first_name, last_name, id_number, mobile: "0825550000"}' <<<"$BODY")"
check "person edited" 0825550000 "$(j .mobile)"
req GET /accounts/$ACC_FAM "$T"; FAM_PATIENT=$(j '.patients[] | select(.dependant_code=="05") | .patient_id')
req PATCH /patients/$FAM_PATIENT "$T" '{"dependant_code":"06"}'; check "dependant renumbered" 06 "$(j .dependant_code)"
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Event","last_name":"Probe"}}}],"guarantor":{"patient":0}}'; EV_ACC=$(j .id)
req PATCH /patients/$FAM_PATIENT "$T" '{"dependant_code":"00"}'; check "rejected edit (rolled back)" 422 $CODE
sleep 0.5; kill $PROBE 2>/dev/null; wait $PROBE 2>/dev/null
pf() { jq -r 'select(.type=="event" and .event=="patient_file.changed") | .account_id' "$J/ws_people"; }
check "person edit announces every file they're on as a patient" 2 "$(pf | grep -cE "^($ACC1|$ACC_VISIT)$")"
GUARANTEED=$($PSQL -tAc "SELECT a.id FROM accounts a JOIN patients pt ON pt.account_id = a.id JOIN persons p ON p.id = pt.person_id WHERE p.first_name = 'Lwazi'")
check "...and the file they pay for as guarantor" 1 "$(pf | grep -c "^$GUARANTEED$")"
check "renumbering announces the family file" 1 "$(pf | grep -c "^$ACC_FAM$")"
check "new file announced" 1 "$(pf | grep -c "^$EV_ACC$")"
check "rejected edits announce nothing (3 + 1 + 1 events in total)" 5 "$(pf | wc -l | tr -d ' ')"
check "events carry ids, not names" 0 "$(grep -cE 'Thandi|Nkosi|Probe' "$J/ws_people")"

echo "== patient list (POST /patients/search)"
req POST /patients/search "$T" '{"query":"nkosi"}'
check "name search finds every Nkosi patient row" 3 "$(j .total)"
check "ID numbers masked in the list" "900215******8" "$(jq -r '[.items[] | select(.first_name=="Thandi")][0].id_number_masked' <<<"$BODY")"
check "list never carries a full ID number" 0 "$(grep -c 9002150123088 <<<"$BODY")"
req POST /patients/search "$T" '{"query":"nkosi","page":2,"page_size":1}'
check "paged on the server" "1 3 2" "$(j '"\(.items | length) \(.total) \(.page)"')"
req POST /patients/search "$T" '{"query":"FAM-1"}'
check "membership number search" 4 "$(j .total)"
check "medical aid, plan and main member in the row" "Test Health Classic Naledi Mokoena" \
  "$(j '.items[0] | "\(.scheme_name) \(.plan_name) \(.main_member.first_name) \(.main_member.last_name)"')"
req POST /persons/search "$T" '{"query":"fam-1"}'; check "person search also matches membership numbers" 4 "$(jq length <<<"$BODY")"
req POST /patients/search "$T" '{"query":"0001"}'; check "file number search" "1" "$(j '.items[0].account_no')"
LWAZI=$($PSQL -tAc "SELECT pt.id FROM patients pt JOIN persons p ON p.id = pt.person_id WHERE p.first_name = 'Lwazi'")
req PUT /patients/$LWAZI/status "$T" '{"status":"inactive"}'; check "patient marked inactive" inactive "$(j .status)"
req POST /patients/search "$T" '{"query":"nkosi"}'; check "inactive hidden by default" 2 "$(j .total)"
req POST /patients/search "$T" '{"query":"nkosi","status":"inactive"}'; check "inactive filter" Lwazi "$(j '.items[0].first_name')"
req POST /patients/search "$T" '{"query":"nkosi","status":"all"}'; check "all filter" 3 "$(j .total)"
req GET /accounts/$ACC_FAM "$T"; check "file view shows each patient's status" active "$(j '.patients[0].status')"
req PUT /patients/$LWAZI/status "$T" '{"status":"active"}'; check "reactivated" active "$(j .status)"

echo "== inactive reason, and deceased"
req PUT /patients/$LWAZI/status "$T" '{"status":"inactive","reason":"moved"}'
check "inactive with a reason" "inactive moved" "$(j '"\(.status) \(.inactive_reason)"')"
req PUT /patients/$LWAZI/status "$T" '{"status":"active","reason":"moved"}'
check "reason with active status is rejected" 422 $CODE
req PUT /patients/$LWAZI/status "$T" '{"status":"active"}'
check "reactivated clears the reason" null "$(j .inactive_reason)"

LWAZI_PERSON=$($PSQL -tAc "SELECT person_id FROM patients WHERE id = '$LWAZI'")
DOD=$(date -u -d '-30 days' +%F)
req PUT /patients/$LWAZI/deceased "$T" "{\"date_of_death\":\"$DOD\"}"
check "marked deceased" "inactive deceased" "$(j '"\(.status) \(.inactive_reason)"')"
check "date of death recorded on the person" "$DOD" "$($PSQL -tAc "SELECT date_of_death FROM persons WHERE id = '$LWAZI_PERSON'")"
LWAZI_ACCOUNT=$($PSQL -tAc "SELECT account_id FROM patients WHERE id = '$LWAZI'")
req GET /patient-files/$LWAZI_ACCOUNT "$T"
check "the file view shows the reason and date of death too" "inactive deceased $DOD" \
  "$(j '.patients[] | select(.patient_id=="'"$LWAZI"'") | "\(.status) \(.inactive_reason) \(.date_of_death)"')"
req PUT /patients/$LWAZI/deceased "$T" '{"date_of_death":"2999-01-01"}'
check "a future date of death is rejected" 422 $CODE
req PUT /patients/$LWAZI/status "$T" '{"status":"active"}'
check "a mistaken deceased marking can still be reactivated" active "$(j .status)"
check "but the date of death itself is never cleared" "$DOD" "$($PSQL -tAc "SELECT date_of_death FROM persons WHERE id = '$LWAZI_PERSON'")"
req GET /patient-files/settings "$T"; check "file mode for the new-file flow" debtor_per_visit "$(j .file_mode)"
req GET /patient-files/$ACC_FAM "$T"; check "patient staff can open a file" "4 FAM-1" "$(j '"\(.patients | length) \(.medical_aid.membership_number)"')"
req POST /patients/search "$T" '{}'; check "empty query lists everyone, paged" 25 "$(j .page_size)"

echo "== duplicate people"
req POST /roles "$T" '{"name":"Reception","permissions":["patients.view","patients.manage"]}'; RROLE=$(j .id)
req POST /users "" '{"email":"frontdesk@clinic.co.za","full_name":"Front Desk","password":"another good password"}'; REC_USER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$REC_USER', 'active', now())"
req PUT /members/$REC_USER/roles "$T" "{\"role_ids\":[\"$RROLE\"]}"
req POST /auth/login "" "{\"email\":\"frontdesk@clinic.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/frontdesk"; REC=$(j .access_token)
req GET /persons/duplicates "$REC"; check "reception (no people.merge) can't list duplicates -> 403" 403 $CODE
req POST /persons/merge "$REC" '{"keep_person_id":"'$EXTRA'","merge_person_ids":["'$PERSON1'"],"fields":{"first_name":"X","last_name":"Y"}}'
check "reception can't merge -> 403" 403 $CODE

# Same ID number: the uq constraint only blocks an exact (id_type, id_number)
# match, so a mistyped id_type is how two records with the same number
# actually end up side by side.
req POST /persons "$T" '{"first_name":"Vusi","last_name":"Radebe","id_number":"8505055000087"}'; DUPA=$(j .id)
req POST /persons "$T" '{"first_name":"Vusimuzi","last_name":"Radebe","id_type":"other","id_number":"8505055000087"}'; DUPB=$(j .id)
check "second record created despite a matching ID number (different id_type)" 201 $CODE

req POST /persons "$T" '{"first_name":"Same","last_name":"Name","date_of_birth":"1988-04-02"}'; DUPC=$(j .id)
req POST /persons "$T" '{"first_name":"same","last_name":"NAME","date_of_birth":"1988-04-02"}'; DUPD=$(j .id)

req GET /persons/duplicates "$T"
check "found the same-id-number group" 2 "$(jq -r '[.[] | select(.reason=="same_id_number")][0].people | length' <<<"$BODY")"
check "id number group names both records" "Vusi,Vusimuzi" \
  "$(jq -r '[.[] | select(.reason=="same_id_number")][0].people | map(.first_name) | join(",")' <<<"$BODY")"
check "found the same-name-dob group" 2 "$(jq -r '[.[] | select(.reason=="same_name_and_dob")][0].people | length' <<<"$BODY")"
check "an unrelated person is in neither group" 0 \
  "$(jq -r "[.[].people[] | select(.id==\"$EXTRA\")] | length" <<<"$BODY")"

req POST /patient-files "$T" '{"patients":[{"person":{"existing":"'$DUPB'"}}],"guarantor":{"patient":0}}'; DUPB_ACC=$(j .id)

req POST /persons/merge "$T" '{"keep_person_id":"'$DUPA'","merge_person_ids":["'$DUPA'"],"fields":{"first_name":"Vusi","last_name":"Radebe"}}'
check "the keeper can't also be listed as a duplicate -> 422" 422 $CODE
req POST /persons/merge "$T" '{"keep_person_id":"'$DUPA'","merge_person_ids":[],"fields":{"first_name":"Vusi","last_name":"Radebe"}}'
check "merging nothing -> 422" 422 $CODE

req POST /persons/merge "$T" '{"keep_person_id":"'$DUPA'","merge_person_ids":["'$DUPB'"],"fields":{"first_name":"Vusi","last_name":"Radebe","id_number":"8505055000087","mobile":"0825551111"}}'
check "merge succeeds" 200 $CODE
check "kept record has the chosen final fields" 0825551111 "$(j .mobile)"

req GET /accounts/$DUPB_ACC "$T"
check "the duplicate's file now carries the kept person" "$DUPA" "$(j '.patients[0].person_id')"
req GET /persons/$DUPB "$T"
check "merged-away record stays on file, marked merged (nothing deleted)" "$DUPA" "$(j .merged_into_person_id)"
req PUT /persons/$DUPB "$T" '{"first_name":"Should","last_name":"Fail"}'
check "editing a merged-away record -> 409" 409 $CODE
req POST /persons/merge "$T" '{"keep_person_id":"'$DUPC'","merge_person_ids":["'$DUPB'"],"fields":{"first_name":"Same","last_name":"Name","date_of_birth":"1988-04-02"}}'
check "merging an already-merged record -> 409" 409 $CODE
req POST /persons/search "$T" '{"query":"Vusimuzi"}'
check "merged-away record no longer searchable" 0 "$(jq length <<<"$BODY")"

check "audit log recorded the merge" 1 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='person.merged' AND entity_id='$DUPA'")"
check "audit details carry ids, not personal information" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='person.merged' AND details::text ~* 'Vusi|Radebe'")"

# Two people already on the same file can't be merged without resolving that first.
req PATCH /tenants/current "$T" '{"file_mode":"family_per_file"}'
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Both","last_name":"Onfile"}}},{"person":{"new":{"first_name":"Also","last_name":"Onfile"}},"dependant_code":"01"}],"guarantor":{"patient":0}}'
BOTH_A=$(jq -r '.patients[] | select(.dependant_code=="00") | .person_id' <<<"$BODY")
BOTH_B=$(jq -r '.patients[] | select(.dependant_code=="01") | .person_id' <<<"$BODY")
req POST /persons/merge "$T" '{"keep_person_id":"'$BOTH_A'","merge_person_ids":["'$BOTH_B'"],"fields":{"first_name":"Both","last_name":"Onfile"}}'
check "merging two people already on the same file -> 409" 409 $CODE
contains "explains why" "resolve that first" "$(j .error.message)"

echo "== isolation"
req POST /users "" '{"email":"other@clinic.co.za","full_name":"Dr Other","password":"another good password"}'
req POST /auth/login "" '{"email":"other@clinic.co.za","password":"another good password"}' "$J/other"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Clinic Q","slug":"clinic-q"}'; Q=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$Q\"}" "$J/other"; O=$(j .access_token)
req GET /persons/$PERSON1 "$O"; check "other practice can't read person -> 404" 404 $CODE
req GET /accounts/$ACC1 "$O"; check "other practice can't read account -> 404" 404 $CODE
req GET /patient-files/$ACC1 "$O"; check "other practice can't open the file -> 404" 404 $CODE
req POST /persons/search "$O" '{"query":"nkosi"}'; check "other practice search finds nothing" 0 "$(jq length <<<"$BODY")"
req POST /patients/search "$O" '{"query":"nkosi"}'; check "other practice's patient list is separate" 0 "$(j .total)"
req POST /accounts/$ACC_FAM/patients "$O" '{"person_id":"'$EXTRA'","dependant_code":"08"}'
check "other practice can't add to account -> 404" 404 $CODE
req POST /patient-files "$O" '{"patients":[{"person":{"existing":"'$PERSON1'"}}],"guarantor":{"patient":0}}'
check "other practice can't open a file for our person -> 404" 404 $CODE
req POST /patient-files "$O" '{"patients":[{"person":{"new":{"first_name":"Q","last_name":"Patient"}}}],"guarantor":{"patient":0}}'
check "account numbers are per practice" 1 "$(j .account_no)"

summary
