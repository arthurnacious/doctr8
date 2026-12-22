#!/usr/bin/env bash
# Cash-up and banking e2e: daily cash-up per location (expected vs counted,
# variance, one close per location/day), bank statement import and
# auto-matching, and manual match/ignore for what's left in the review
# queue. Permissions, validation and isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }
sa_date() { TZ=Africa/Johannesburg date -d "$1" +%F; }
TODAY=$(sa_date today)

echo "== setup"
req POST /users "" '{"email":"owner@cashup.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@cashup.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Cashup Clinic","slug":"cashup-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)

req POST /locations "$T" '{"name":"Main Rooms"}'; LOC1=$(j .id)
req POST /locations "$T" '{"name":"Satellite"}'; LOC2=$(j .id)

# A role with neither billing.view nor cashup.manage.
req POST /roles "$T" '{"name":"Reception","permissions":["patients.view"]}'; RROLE=$(j .id)
req POST /users "" '{"email":"reception@cashup.co.za","full_name":"Front Desk","password":"another good password"}'; REC_USER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$REC_USER', 'active', now())"
req PUT /members/$REC_USER/roles "$T" "{\"role_ids\":[\"$RROLE\"]}"
req POST /auth/login "" "{\"email\":\"reception@cashup.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/rec"; R=$(j .access_token)

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Payer","last_name":"One"}}}],"guarantor":{"patient":0}}'
ACC=$(j .id)

echo "== cash-up: expected totals"
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":11000,\"location_id\":\"$LOC1\"}"
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"card\",\"amount_cents\":5500,\"location_id\":\"$LOC1\"}"
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":7700,\"location_id\":\"$LOC2\"}"
req POST /refunds "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":2000,\"location_id\":\"$LOC1\"}"

req GET "/cashup?location_id=$LOC1" "$R"; check "reception can't view cash-up -> 403" 403 $CODE
req GET "/cashup?location_id=$LOC1" "$T"
check "LOC1 expected cash nets the refund" 9000 "$(j .expected.cash_cents)"
check "LOC1 expected card" 5500 "$(j .expected.card_cents)"
check "LOC1 not closed yet" null "$(j .closed)"
req GET "/cashup?location_id=$LOC2" "$T"
check "LOC2 only sees its own payment" "7700 0" "$(j '"\(.expected.cash_cents) \(.expected.card_cents)"')"
req GET "/cashup?location_id=00000000-0000-0000-0000-000000000000" "$T"
check "unknown location -> 404" 404 $CODE

echo "== cash-up: closing"
req POST /cashup/close "$R" "{\"location_id\":\"$LOC1\",\"counted_cash_cents\":9000,\"counted_card_cents\":5500,\"counted_eft_cents\":0}"
check "reception can't close -> 403" 403 $CODE
req POST /cashup/close "$T" "{\"location_id\":\"$LOC1\",\"counted_cash_cents\":-1,\"counted_card_cents\":5500,\"counted_eft_cents\":0}"
check "negative counted amount -> 422" 422 $CODE
req POST /cashup/close "$T" "{\"location_id\":\"$LOC1\",\"business_date\":\"2999-01-01\",\"counted_cash_cents\":0,\"counted_card_cents\":0,\"counted_eft_cents\":0}"
check "a future business_date -> 422" 422 $CODE
req POST /cashup/close "$T" "{\"location_id\":\"$LOC1\",\"counted_cash_cents\":9000,\"counted_card_cents\":5500,\"counted_eft_cents\":0,\"notes\":\"all square\"}"
check "closed with no variance" "201 0" "$CODE $(j .variance_cents)"
req GET "/cashup?location_id=$LOC1" "$T"
check "now shows as closed" "9000 0" "$(j '"\(.closed.counted_cash_cents) \(.closed.variance_cents)"')"
req POST /cashup/close "$T" "{\"location_id\":\"$LOC1\",\"counted_cash_cents\":9000,\"counted_card_cents\":5500,\"counted_eft_cents\":0}"
check "closing the same location/day twice -> 409" 409 $CODE

YDAY=$(sa_date yesterday)
req POST /cashup/close "$T" "{\"location_id\":\"$LOC1\",\"business_date\":\"$YDAY\",\"counted_cash_cents\":500,\"counted_card_cents\":0,\"counted_eft_cents\":0}"
check "counting cash on a day nothing was taken is a surplus variance" 500 "$(j .variance_cents)"

echo "== bank reconciliation: import and auto-match"
req POST /bank-statements/import "$R"; check "reception can't import -> 403" 403 $CODE
req POST /bank-statements/import "$T"
check "every real payment matched, plus one noise line left over" "4 3 1" \
  "$(j '"\(.lines_imported) \(.lines_matched) \(.lines_unmatched)"')"

req GET "/bank-statement-lines?status=unmatched" "$R"; check "reception can't view the queue -> 403" 403 $CODE
req GET "/bank-statement-lines?status=unmatched" "$T"
check "the leftover line is the unexplained deposit" "1 Unknown deposit" "$(j '"\(length) \(.[0].description)"')"
NOISE1=$(j '.[0].id')
req GET "/bank-statement-lines?status=matched" "$T"; check "the three real payments auto-matched" 3 "$(jq length <<<"$BODY")"

echo "== bank reconciliation: manual match"
req POST /payments "$T" "{\"account_id\":\"$ACC\",\"method\":\"cash\",\"amount_cents\":9900,\"location_id\":\"$LOC1\"}"
TX4=$(j .id)
req POST "/bank-statement-lines/$NOISE1/match" "$R" "{\"transaction_id\":\"$TX4\"}"
check "reception can't match -> 403" 403 $CODE
req POST "/bank-statement-lines/$NOISE1/match" "$T" '{"transaction_id":"00000000-0000-0000-0000-000000000000"}'
check "matching to an unknown transaction -> 422" 422 $CODE
req POST "/bank-statement-lines/$NOISE1/match" "$T" "{\"transaction_id\":\"$TX4\"}"
check "manually matched" "matched $TX4" "$(j '"\(.status) \(.matched_transaction_id)"')"
req POST "/bank-statement-lines/$NOISE1/match" "$T" "{\"transaction_id\":\"$TX4\"}"
check "matching an already-matched line -> 409" 409 $CODE

req POST /bank-statements/import "$T"
check "nothing left unreconciled; just a fresh noise line" "1 0 1" \
  "$(j '"\(.lines_imported) \(.lines_matched) \(.lines_unmatched)"')"
req GET "/bank-statement-lines?status=unmatched" "$T"; NOISE2=$(j '.[0].id')

req POST "/bank-statement-lines/$NOISE2/match" "$T" "{\"transaction_id\":\"$TX4\"}"
check "a transaction already reconciled can't be matched again -> 422" 422 $CODE

echo "== bank reconciliation: ignore"
req POST "/bank-statement-lines/$NOISE2/ignore" "$R"; check "reception can't ignore -> 403" 403 $CODE
req POST "/bank-statement-lines/$NOISE2/ignore" "$T"; check "ignored" ignored "$(j .status)"
req POST "/bank-statement-lines/$NOISE2/ignore" "$T"; check "ignoring an already-ignored line -> 409" 409 $CODE
req POST "/bank-statement-lines/00000000-0000-0000-0000-000000000000/ignore" "$T"
check "unknown line -> 404" 404 $CODE

summary
