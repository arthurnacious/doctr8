#!/usr/bin/env bash
# Reporting e2e: KPIs, cashflow, registrations, debtors ageing, claims
# funnel, rejection reasons, revenue breakdowns, permission gating
# (reports.view, and reports.financial for revenue by practitioner), the
# daily_metric rollup's history path, validation, and tenant isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$@" <<<"$BODY"; }
sa_date() { TZ=Africa/Johannesburg date -d "$1" +%F; }
TODAY=$(sa_date today)
YDAY=$(sa_date yesterday)

invoice() { # account patient treating tariff_unit_cents icd10 -> json
  jq -nc --arg a "$1" --arg p "$2" --arg d "$3" --arg c "$ROOMS" --arg u "$4" --arg icd "$5" \
    '{account_id:$a, patient_id:$p, treating_provider_id:$d, service_centre_id:$c,
      lines:[{tariff_code:"0190", unit_price_cents:($u|tonumber), icd10_codes:[$icd]}]}'
}

echo "== setup"
req POST /users "" '{"email":"reports@clinic.co.za","full_name":"Dr Reports","password":"a very good password"}'
req POST /auth/login "" '{"email":"reports@clinic.co.za","password":"a very good password"}' "$J/owner"; T=$(j .access_token)
req POST /tenants "$T" '{"name":"Reporting Clinic","slug":"reporting-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
check "owner has reports.view and reports.financial" "true true" "$(j '"\(.permissions | any(.=="reports.view")) \(.permissions | any(.=="reports.financial"))"')"

$PSQL -q -c "INSERT INTO tariff_codes (code_set, code, description) VALUES ('CCSA', '0190', 'Consult, reporting fixture') ON CONFLICT DO NOTHING"
$PSQL -q -c "INSERT INTO icd10_codes (code, description) VALUES ('J06.9', 'URTI, reporting fixture'), ('Z00.0', 'Check-up, reporting fixture') ON CONFLICT DO NOTHING"
read -r SCHEME PLAN < <($PSQL -tA -F' ' -c "
  WITH s AS (INSERT INTO medical_schemes (name) VALUES ('Reporting Health') RETURNING id),
       p AS (INSERT INTO medical_scheme_plans (scheme_id, name) SELECT id, 'Core' FROM s RETURNING id)
  SELECT (SELECT id FROM s), (SELECT id FROM p)")
req GET /service-centres "$T"; ROOMS=$(j '.[0].id')

req POST /providers "$T" '{"kind":"practice","title":"Dr","first_name":"Ayanda","last_name":"First"}'; DOC1=$(j .id)
req POST /providers "$T" '{"kind":"practice","title":"Dr","first_name":"Zola","last_name":"Second"}'; DOC2=$(j .id)

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Zanele","last_name":"Khumalo"}}}],"guarantor":{"patient":0}}'
PRIV=$(j .id); ZANELE=$(j '.patients[0].patient_id')
req POST /patient-files "$T" "{\"patients\":[{\"person\":{\"new\":{\"first_name\":\"Bongani\",\"last_name\":\"Mthembu\"}}}],\"guarantor\":{\"patient\":0},\"medical_aid\":{\"new\":{\"scheme_id\":\"$SCHEME\",\"plan_id\":\"$PLAN\",\"membership_number\":\"RH-1\",\"main_member\":{\"patient\":0}}}}"
MA=$(j .id); BONGANI=$(j '.patients[0].patient_id')

req POST /roles "$T" '{"name":"Reporter","permissions":["reports.view"]}'; RROLE=$(j .id)
req POST /users "" '{"email":"reporter@clinic.co.za","full_name":"Rep Orter","password":"another good password"}'; RUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$RUSER', 'active', now())"
req PUT /members/$RUSER/roles "$T" "{\"role_ids\":[\"$RROLE\"]}"
req POST /auth/login "" "{\"email\":\"reporter@clinic.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rep"; REP=$(j .access_token)

req POST /roles "$T" '{"name":"Reception","permissions":["patients.view"]}'; RECROLE=$(j .id)
req POST /users "" '{"email":"recep@clinic.co.za","full_name":"Front Desk","password":"another good password"}'; RECUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$RECUSER', 'active', now())"
req PUT /members/$RECUSER/roles "$T" "{\"role_ids\":[\"$RECROLE\"]}"
req POST /auth/login "" "{\"email\":\"recep@clinic.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rec"; REC=$(j .access_token)

echo "== today's activity"
req POST /invoices "$T" "$(invoice "$PRIV" "$ZANELE" "$DOC1" 50000 J06.9)"; INV_P=$(j .id)
req POST /invoices "$T" "$(invoice "$MA" "$BONGANI" "$DOC2" 40000 Z00.0)"; INV_M=$(j .id); CLAIM=$(j '.claims[0].id')
req POST /invoices "$T" "$(invoice "$MA" "$BONGANI" "$DOC2" 10000 Z00.0)"; INV_M2=$(j .id); CLAIM2=$(j '.claims[0].id')

# Claim 2 is walked straight to rejected at the database level first: fixture
# data for the reporting feature, not another exercise of the claims
# lifecycle (that's covered exhaustively in billing.sh) — and done before
# claim 1 validates, since a rejected claim is excluded from the duplicate-
# claim check and these two invoices share a patient, tariff and date.
$PSQL -q -c "
  UPDATE claims SET status = 'ready' WHERE id = '$CLAIM2';
  UPDATE claims SET status = 'submitted', submitted_date = '$TODAY' WHERE id = '$CLAIM2';
  UPDATE claims SET status = 'acknowledged' WHERE id = '$CLAIM2';
  UPDATE claims SET status = 'rejected', status_reason = 'Missing authorisation' WHERE id = '$CLAIM2';"
req GET /claims/$CLAIM2 "$T"; check "claim 2 rejected" rejected "$(j .status)"

req POST /claims/$CLAIM/validate "$T"
req POST /claims/$CLAIM/submit "$T"; check "claim 1 accepted (claimed cents end .00)" accepted "$(j .status)"

req POST /payments "$T" "{\"account_id\":\"$PRIV\",\"method\":\"cash\",\"amount_cents\":20000,\"allocations\":[{\"invoice_id\":\"$INV_P\",\"amount_cents\":20000}]}"
check "patient payment recorded" 201 $CODE

req POST /remittances "$T" "{\"scheme_id\":\"$SCHEME\",\"reference\":\"RA-RPT1\",\"received_date\":\"$TODAY\",\"total_cents\":40000}"; RA=$(j .id)
req POST /remittances/$RA/allocations "$T" "{\"account_id\":\"$MA\",\"lines\":[{\"invoice_id\":\"$INV_M\",\"amount_cents\":40000}]}"
check "full allocation" 201 $CODE

echo "== permissions"
req GET "/reports/kpis?from=$TODAY&to=$TODAY" "$REC"; check "no reports.view -> 403" 403 $CODE
req GET "/reports/kpis?from=$TODAY&to=$TODAY" "$REP"; check "reports.view -> 200" 200 $CODE
req GET "/reports/revenue/medical-aids?from=$TODAY&to=$TODAY" "$REP"; check "reports.view sees medical-aid revenue" 200 $CODE
req GET "/reports/revenue/practitioners?from=$TODAY&to=$TODAY" "$REP"; check "reports.view alone can't see revenue by practitioner -> 403" 403 $CODE
req GET "/reports/revenue/practitioners?from=$TODAY&to=$TODAY" "$T"; check "owner (reports.financial) sees revenue by practitioner" 200 $CODE

echo "== validation"
req GET "/reports/kpis?from=$TODAY&to=$YDAY" "$T"; check "from after to -> 422" 422 $CODE
req GET "/reports/kpis?from=2000-01-01&to=$TODAY" "$T"; check "range over 400 days -> 422" 422 $CODE
req GET "/reports/registrations?from=$TODAY&to=$TODAY&practitioner_id=$DOC1" "$T"
check "registrations can't be filtered by practitioner -> 422" 422 $CODE

echo "== kpis (today's live numbers)"
req GET "/reports/kpis?from=$TODAY&to=$TODAY" "$T"
check "billed today" 100000 "$(j .billed_cents.current)"
check "collected today (scheme 40000 + patient 20000)" 60000 "$(j .collected_cents.current)"
check "collection rate" 60.0 "$(j .collection_rate_pct.current)"
check "nothing is over 90 days yet" 0 "$(j .debtors_over_90_cents.current)"
check "comparison period starts the day before" "$YDAY" "$(j .period.comparison_from)"

echo "== cashflow"
req GET "/reports/cashflow?from=$TODAY&to=$TODAY&bucket=day" "$T"
check "one point for today" 1 "$(jq length <<<"$BODY")"
check "cashflow billed" 100000 "$(j '.[0].billed_cents')"
check "cashflow collected scheme" 40000 "$(j '.[0].collected_scheme_cents')"
check "cashflow collected patient" 20000 "$(j '.[0].collected_patient_cents')"

echo "== registrations"
req GET "/reports/registrations?from=$TODAY&to=$TODAY" "$T"
check "two new patient files today" 2 "$(j '.[0].new_patient_files')"
check "no dependants added today" 0 "$(j '.[0].new_dependants')"

echo "== debtors ageing"
req GET "/reports/debtors-ageing?as_of=$TODAY" "$T"
check "current band, medical aid (10000 still owed on INV_M2)" 10000 "$(j '.medical_aid[0]')"
check "current band, patient (30000 still owed on INV_P)" 30000 "$(j '.patient[0]')"
check "nothing in later bands" 0 "$(j '.total[1]')"

echo "== claims funnel"
req GET "/reports/claims-funnel?from=$TODAY&to=$TODAY" "$T"
check "two claims submitted today" 2 "$(j .submitted.count)"
check "cohort billed total" 50000 "$(j .submitted.cents)"
check "one ended up paid" "1 40000" "$(j '"\(.paid.count) \(.paid.cents)"')"
check "one ended up rejected" "1 10000" "$(j '"\(.rejected.count) \(.rejected.cents)"')"
check "none still just accepted" 0 "$(j .accepted.count)"

req GET "/reports/claims-funnel/rejection-reasons?from=$TODAY&to=$TODAY" "$T"
check "rejection reason recorded" "Missing authorisation" "$(j '.[0].reason')"
check "rejection amount" 10000 "$(j '.[0].cents')"

echo "== revenue breakdowns"
req GET "/reports/revenue/practitioners?from=$TODAY&to=$TODAY" "$T"
check "two practitioners billed equally" "100000" "$(j '[.[].billed_cents] | add | tostring')"
req GET "/reports/revenue/medical-aids?from=$TODAY&to=$TODAY" "$T"
check "scheme and private split evenly" "50000 50000" "$(j 'sort_by(.label) | "\(.[0].billed_cents) \(.[1].billed_cents)"')"
req GET "/reports/revenue/tariffs?from=$TODAY&to=$TODAY" "$T"
check "one tariff code, full amount" "0190 100000" "$(j '"\(.[0].code) \(.[0].billed_cents)"')"
req GET "/reports/revenue/icd10-chapters?from=$TODAY&to=$TODAY" "$T"
check "respiratory and factors-influencing-health chapters" "50000 50000" "$(j 'sort_by(.code) | "\(.[0].billed_cents) \(.[1].billed_cents)"')"

echo "== rollup history path"
$PSQL -q -c "INSERT INTO daily_metric (tenant_id, metric_date, practitioner_id, billed_cents, collected_scheme_cents, collected_patient_cents, credit_notes_cents, new_patient_files, new_dependants, claims_submitted, claims_accepted, claims_rejected) VALUES ('$P', '$YDAY', NULL, 7000, 1000, 2000, 0, 1, 0, 0, 0, 0)"
req GET "/reports/kpis?from=$YDAY&to=$YDAY" "$T"
check "reads straight from the rollup for a past day" "7000 3000" "$(j '"\(.billed_cents.current) \(.collected_cents.current)"')"
req GET "/reports/kpis?from=$YDAY&to=$TODAY" "$T"
check "history plus today's live numbers" "107000 63000" "$(j '"\(.billed_cents.current) \(.collected_cents.current)"')"

echo "== tenant isolation"
req POST /users "" '{"email":"other-reports@clinic.co.za","full_name":"Dr Other","password":"a very good password"}'
req POST /auth/login "" '{"email":"other-reports@clinic.co.za","password":"a very good password"}' "$J/o"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Other Clinic","slug":"other-reporting-clinic"}'; OP=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$OP\"}" "$J/o"; O=$(j .access_token)
req GET /service-centres "$O"; OROOMS=$(j '.[0].id')
req POST /providers "$O" '{"kind":"practice","last_name":"Other"}'; ODOC=$(j .id)
req POST /patient-files "$O" '{"patients":[{"person":{"new":{"first_name":"Someone","last_name":"Else"}}}],"guarantor":{"patient":0}}'; OPRIV=$(j .id); OPAT=$(j '.patients[0].patient_id')
req POST /invoices "$O" "$(jq -nc --arg a "$OPRIV" --arg p "$OPAT" --arg d "$ODOC" --arg c "$OROOMS" '{account_id:$a, patient_id:$p, treating_provider_id:$d, service_centre_id:$c, lines:[{tariff_code:"0190", unit_price_cents:99999, icd10_codes:["J06.9"]}]}')"
check "other tenant's invoice created" 201 $CODE
req GET "/reports/kpis?from=$TODAY&to=$TODAY" "$T"
check "first tenant's billed total is unaffected by another tenant's invoice" 100000 "$(j .billed_cents.current)"

summary
