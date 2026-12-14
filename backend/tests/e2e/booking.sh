#!/usr/bin/env bash
# Booking stage 1 e2e: appointment types, locations and rooms, practitioner
# working hours and their exceptions. Permissions, validation, audit log,
# isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

echo "== setup"
req POST /users "" '{"email":"owner@booking.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@booking.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Booking Clinic","slug":"booking-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)

$PSQL -q -c "INSERT INTO tariff_codes (code_set, code, description) VALUES ('CCSA', '0192', 'Specialist consult, booking fixture') ON CONFLICT DO NOTHING"
TARIFF=$($PSQL -tAc "SELECT id FROM tariff_codes WHERE code_set = 'CCSA' AND code = '0192'")

# A practitioner (the practice's own provider) and a viewer-only role.
req POST /providers "$T" '{"kind":"practice","title":"Dr","last_name":"Mokoena"}'; DOC=$(j .id)
req POST /roles "$T" '{"name":"Viewer","permissions":["diary.view"]}'; VROLE=$(j .id)
req POST /users "" '{"email":"viewer@booking.co.za","full_name":"Dia Viewer","password":"another good password"}'; VUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$VUSER', 'active', now())"
req PUT /members/$VUSER/roles "$T" "{\"role_ids\":[\"$VROLE\"]}"
req POST /auth/login "" "{\"email\":\"viewer@booking.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/viewer"; V=$(j .access_token)

echo "== appointment types"
req POST /appointment-types "$T" "{\"name\":\"Consult\",\"default_duration_mins\":30,\"color\":\"#3ee26c\",\"tariff_code_ids\":[\"$TARIFF\"]}"
check "create succeeds" 201 $CODE
AT=$(j .id)
check "duration recorded" 30 "$(j .default_duration_mins)"
check "color lowercased" "#3ee26c" "$(j .color)"
check "tariffs recorded" "$TARIFF" "$(j '.tariff_code_ids[0]')"

req POST /appointment-types "$T" '{"name":"Bad","default_duration_mins":0,"color":"#3ee26c"}'
check "zero duration -> 422" 422 $CODE
req POST /appointment-types "$T" '{"name":"Bad","default_duration_mins":30,"color":"not-a-color"}'
check "bad color -> 422" 422 $CODE
req POST /appointment-types "$T" '{"name":"Consult","default_duration_mins":30,"color":"#3ee26c"}'
check "duplicate name -> 409" 409 $CODE
req POST /appointment-types "$T" "{\"name\":\"Bad\",\"default_duration_mins\":30,\"color\":\"#3ee26c\",\"tariff_code_ids\":[\"$($PSQL -tAc "SELECT gen_random_uuid()")\"]}"
check "unknown tariff code -> 422" 422 $CODE

req POST /appointment-types "$V" '{"name":"NoPerm","default_duration_mins":30,"color":"#3ee26c"}'
check "viewer (no booking.manage_settings) can't create -> 403" 403 $CODE

req GET /appointment-types "$V"
check "viewer can list" 1 "$(jq length <<<"$BODY")"

req PUT /appointment-types/$AT "$T" '{"default_duration_mins":45,"tariff_code_ids":[]}'
check "update changes duration" 45 "$(j .default_duration_mins)"
check "update clears tariffs" 0 "$(jq '.tariff_code_ids | length' <<<"$BODY")"
req PUT /appointment-types/$AT "$T" '{"is_active":false}'
check "can be deactivated" false "$(j .is_active)"
req GET "/appointment-types?include_inactive=false" "$T"
check "inactive hidden by default" 0 "$(jq length <<<"$BODY")"

echo "== locations and rooms"
req POST /locations "$T" '{"name":"Main branch"}'
check "location created" 201 $CODE
LOC=$(j .id)
req POST /locations "$T" '{"name":"Main branch"}'
check "duplicate location name -> 409" 409 $CODE
req PUT /locations/$LOC "$T" '{"name":"Main Branch Renamed"}'
check "location renamed" "Main Branch Renamed" "$(j .name)"

req POST /locations/$LOC/rooms "$T" '{"name":"Room 1"}'
check "room created" 201 $CODE
ROOM=$(j .id)
req POST /locations/$LOC/rooms "$T" '{"name":"Room 1"}'
check "duplicate room name at the same location -> 409" 409 $CODE
req PUT /rooms/$ROOM "$T" '{"is_active":false}'
check "room deactivated" false "$(j .is_active)"
req GET /locations/$LOC/rooms "$T"
check "inactive room hidden by default" 0 "$(jq length <<<"$BODY")"

req POST /locations/$LOC/rooms "$V" '{"name":"NoPerm"}'
check "viewer can't create a room -> 403" 403 $CODE

echo "== working hours"
req POST /providers/$DOC/working-hours "$T" "{\"location_id\":\"$LOC\",\"weekday\":0,\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "morning shift created" 201 $CODE
WH1=$(j .id)
req POST /providers/$DOC/working-hours "$T" "{\"location_id\":\"$LOC\",\"weekday\":0,\"starts_at\":\"13:00:00\",\"ends_at\":\"17:00:00\"}"
check "afternoon shift (same day, no overlap) created" 201 $CODE
req POST /providers/$DOC/working-hours "$T" "{\"location_id\":\"$LOC\",\"weekday\":0,\"starts_at\":\"11:00:00\",\"ends_at\":\"14:00:00\"}"
check "overlapping shift -> 422" 422 $CODE
req POST /providers/$DOC/working-hours "$T" "{\"location_id\":\"$LOC\",\"weekday\":9,\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "bad weekday -> 422" 422 $CODE

req POST /providers "$T" '{"kind":"external","last_name":"Referrer","hpcsa_number":"MP9999999"}'; EXT=$(j .id)
req POST /providers/$EXT/working-hours "$T" "{\"location_id\":\"$LOC\",\"weekday\":1,\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "an external (non-practice) provider can't get working hours -> 422" 422 $CODE

req GET /providers/$DOC/working-hours "$T"
check "two shifts listed, ordered by day then time" "08:00:00 13:00:00" "$(jq -r '[.[].starts_at] | join(" ")' <<<"$BODY")"

req DELETE /working-hours/$WH1 "$T"
check "shift deleted" 204 $CODE
req GET /providers/$DOC/working-hours "$T"
check "one shift left" 1 "$(jq length <<<"$BODY")"

echo "== working hour exceptions"
req POST /locations/$LOC/working-hour-exceptions "$T" '{"date":"2026-12-25","kind":"public_holiday"}'
check "location-wide holiday recorded" 201 $CODE
EX1=$(j .id)
check "applies to no one in particular" null "$(j .provider_id)"

req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"2026-12-24\",\"kind\":\"leave\"}"
check "a day of leave recorded" 201 $CODE

req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"2026-12-26\",\"kind\":\"half_day\"}"
check "half_day without hours -> 422" 422 $CODE
req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"2026-12-26\",\"kind\":\"half_day\",\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "half_day with hours succeeds" 201 $CODE
req POST /locations/$LOC/working-hour-exceptions "$T" '{"date":"2026-12-25","kind":"leave","starts_at":"08:00:00","ends_at":"12:00:00"}'
check "leave must not carry hours -> 422" 422 $CODE

req GET "/working-hour-exceptions?from=2026-12-01&to=2026-12-31" "$T"
check "three exceptions in December" 3 "$(jq length <<<"$BODY")"
req GET "/working-hour-exceptions?from=2026-12-01&to=2026-12-31&provider_id=$DOC" "$T"
check "filtering by provider includes the location-wide one too" 3 "$(jq length <<<"$BODY")"

req DELETE /working-hour-exceptions/$EX1 "$T"
check "exception removed" 204 $CODE
req GET "/working-hour-exceptions?from=2026-12-01&to=2026-12-31" "$T"
check "back to two" 2 "$(jq length <<<"$BODY")"

echo "== audit log"
check "appointment type creation audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='appointment_type.created' AND entity_id='$AT'")"
check "location creation audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='location.created' AND entity_id='$LOC'")"
check "room creation audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='room.created' AND entity_id='$ROOM'")"
check "working hours audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='working_hours.deleted' AND entity_id='$WH1'")"
check "audit details carry ids and enum values only, no free text" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log
                  WHERE (action LIKE 'appointment_type.%' OR action LIKE 'location.%' OR action LIKE 'room.%' OR action LIKE 'working_hour%')
                    AND details::text ~* 'Consult|Main Branch|Room 1|Mokoena'")"

echo "== isolation"
req POST /users "" '{"email":"other@booking.co.za","full_name":"Dr Other","password":"another good password"}'
req POST /auth/login "" '{"email":"other@booking.co.za","password":"another good password"}' "$J/other"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Other Clinic","slug":"other-booking-clinic"}'; Q=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$Q\"}" "$J/other"; O=$(j .access_token)
req GET /appointment-types "$O"
check "other practice sees no appointment types" 0 "$(jq length <<<"$BODY")"
req GET /locations "$O"
check "other practice sees no locations" 0 "$(jq length <<<"$BODY")"
req PUT /appointment-types/$AT "$O" '{"is_active":false}'
check "other practice can't edit this one -> 404" 404 $CODE

summary
