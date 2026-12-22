#!/usr/bin/env bash
# Ledger e2e: the balance-check re-derivation, the five finance reports
# (kinds summary, journal, collections, outstanding, adjustments),
# month-end close and the lock it places on posting into a closed period.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }
sa_date() { TZ=Africa/Johannesburg date -d "$1" +%F; }
TODAY=$(sa_date today)
# The last day of the month before this one: always a real, already-past period.
PRIOR_MONTH_END=$(sa_date "$(date -d "$(date -d "$TODAY" +%Y-%m-01) -1 day" +%F)")

echo "== setup"
req POST /users "" '{"email":"owner@ledger.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@ledger.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Ledger Clinic","slug":"ledger-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)

req POST /roles "$T" '{"name":"Reception","permissions":["patients.view"]}'; RROLE=$(j .id)
req POST /users "" '{"email":"reception@ledger.co.za","full_name":"Front Desk","password":"another good password"}'; REC_USER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$REC_USER', 'active', now())"
req PUT /members/$REC_USER/roles "$T" "{\"role_ids\":[\"$RROLE\"]}"
req POST /auth/login "" "{\"email\":\"reception@ledger.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rec"; R=$(j .access_token)

$PSQL -q -c "INSERT INTO icd10_codes (code, description) VALUES ('J06.9', 'Acute URTI') ON CONFLICT DO NOTHING;
             INSERT INTO tariff_codes (code_set, code, description) VALUES ('CCSA', '0190', 'Consultation') ON CONFLICT DO NOTHING;"
Y=$(TZ=Africa/Johannesburg date +%Y)
$PSQL -q -c "INSERT INTO tariff_prices (tariff_code_id, plan_id, year, price_cents)
               SELECT id, NULL::uuid, $Y, 50000 FROM tariff_codes WHERE code = '0190'
             ON CONFLICT DO NOTHING;"
req GET /service-centres "$T"; ROOMS=$(j '.[0].id')
req POST /providers "$T" '{"kind":"practice","title":"Dr","first_name":"Ledger","last_name":"Owner"}'; DOC=$(j .id)
req GET /journal-reason-types "$T"; WRITEOFF=$(j '.[] | select(.code == "small_balance_write_off") | .id')

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Payer","last_name":"One"}}}],"guarantor":{"patient":0}}'
ACC=$(j .id); PATIENT=$(j '.patients[0].patient_id')

echo "== post an invoice, a payment and a write-off"
req POST /invoices "$T" "{\"account_id\":\"$ACC\",\"patient_id\":\"$PATIENT\",\"treating_provider_id\":\"$DOC\",\"service_centre_id\":\"$ROOMS\",
  \"lines\":[{\"tariff_code\":\"0190\",\"unit_price_cents\":50000,\"icd10_codes\":[\"J06.9\"]}]}"
check "invoice posted" 201 $CODE
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":45000}"
check "payment posted" 201 $CODE
req POST /journals "$T" "{\"account_id\":\"$ACC\",\"reason_type_id\":\"$WRITEOFF\",\"notes\":\"small balance\",\"entries\":[{\"bucket\":\"patient\",\"amount_cents\":-5000}]}"
check "write-off journal posted" 201 $CODE

echo "== balance check"
req GET /ledger/balance-check "$R"; check "reception can't view -> 403" 403 $CODE
req GET /ledger/balance-check "$T"
check "no discrepancies" "0" "$(j '.discrepancies | length')"
check "at least the one account checked" true "$(j '.accounts_checked >= 1')"

echo "== reports"
req "GET" "/ledger/reports/kinds-summary?from=$TODAY&to=$TODAY" "$T"
check "invoice, payment and journal each show up once" "1 1 1" \
  "$(j '[.[] | select(.kind == "invoice" or .kind == "patient_payment" or .kind == "journal") | .txn_count] | join(" ")')"

req "GET" "/ledger/reports/journal?from=$TODAY&to=$TODAY" "$T"
check "journal report lists all three postings" true "$(j '.total >= 3')"
req "GET" "/ledger/reports/journal?from=$TODAY&to=$TODAY&page=0" "$T"
check "page clamps to 1, not an error" 200 $CODE

req "GET" "/ledger/reports/collections?from=$TODAY&to=$TODAY" "$T"
check "today's cash collections include the payment" 45000 "$(j '.[0].cash_cents')"

req "GET" "/ledger/reports/outstanding?as_of=$TODAY" "$T"
check "patient still owes total minus payment minus write-off" 0 "$(j .patient_cents)"

req "GET" "/ledger/reports/adjustments?from=$TODAY&to=$TODAY" "$T"
check "the write-off is the one adjustment" "1 Small balance write-off" \
  "$(j '"\(length) \(.[0].reason_name)"')"

req "GET" "/ledger/reports/kinds-summary?from=$TODAY&to=$TODAY" "$R"
check "reception can't view reports -> 403" 403 $CODE

echo "== month-end close"
req GET /ledger/closes "$T"; check "nothing closed yet" 0 "$(jq length <<<"$BODY")"
req POST /ledger/closes "$R" "{\"period_end\":\"$PRIOR_MONTH_END\"}"
check "reception can't close -> 403" 403 $CODE
req POST /ledger/closes "$T" "{\"period_end\":\"$TODAY\"}"
check "closing today -> 422" 422 $CODE
req POST /ledger/closes "$T" '{"period_end":"2024-01-15"}'
check "not the last day of a month -> 422" 422 $CODE
req POST /ledger/closes "$T" "{\"period_end\":\"$PRIOR_MONTH_END\"}"
check "closed the prior month" "$PRIOR_MONTH_END" "$(j .period_end)"
req POST /ledger/closes "$T" "{\"period_end\":\"$PRIOR_MONTH_END\"}"
check "closing the same period again -> 409" 409 $CODE
req GET /ledger/closes "$T"; check "one close on record" 1 "$(jq length <<<"$BODY")"

echo "== a closed period rejects new postings"
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":100,\"txn_date\":\"$PRIOR_MONTH_END\"}"
check "posting on the closed day -> 422" 422 $CODE
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":100,\"txn_date\":\"$TODAY\"}"
check "posting today still works" 201 $CODE

summary
