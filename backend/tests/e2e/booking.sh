#!/usr/bin/env bash
# Booking stage 1 e2e: appointment types, locations and rooms, practitioner
# working hours and their exceptions. Permissions, validation, audit log,
# isolation.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

# Booking dates are always relative to "today" so this suite stays green no
# matter when it runs. MON is the next real Monday; $DOC's only remaining
# working-hours shift at $LOC ends up Monday 13:00-17:00 SAST (11:00-15:00 UTC).
MON=$(date -u -d 'next monday' +%F)
TUE=$(date -u -d "$MON +1 day" +%F)
WK2MON=$(date -u -d "$MON +7 days" +%F)
WK2TUE=$(date -u -d "$MON +8 days" +%F)
D_LEAVE=$(date -u -d "$MON -4 days" +%F)
D_HOLIDAY=$(date -u -d "$MON -3 days" +%F)
D_HALFDAY=$(date -u -d "$MON -2 days" +%F)
EXFROM=$(date -u -d "$MON -10 days" +%F)
EXTO=$(date -u -d "$MON -1 day" +%F)
ISOFROM=$(date -u -d "$MON -30 days" +%F)
ISOTO=$(date -u -d "$MON +30 days" +%F)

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
req POST /locations/$LOC/working-hour-exceptions "$T" "{\"date\":\"$D_HOLIDAY\",\"kind\":\"public_holiday\"}"
check "location-wide holiday recorded" 201 $CODE
EX1=$(j .id)
check "applies to no one in particular" null "$(j .provider_id)"

req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"$D_LEAVE\",\"kind\":\"leave\"}"
check "a day of leave recorded" 201 $CODE

req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"$D_HALFDAY\",\"kind\":\"half_day\"}"
check "half_day without hours -> 422" 422 $CODE
req POST /locations/$LOC/working-hour-exceptions "$T" "{\"provider_id\":\"$DOC\",\"date\":\"$D_HALFDAY\",\"kind\":\"half_day\",\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "half_day with hours succeeds" 201 $CODE
req POST /locations/$LOC/working-hour-exceptions "$T" "{\"date\":\"$D_HOLIDAY\",\"kind\":\"leave\",\"starts_at\":\"08:00:00\",\"ends_at\":\"12:00:00\"}"
check "leave must not carry hours -> 422" 422 $CODE

req GET "/working-hour-exceptions?from=$EXFROM&to=$EXTO" "$T"
check "three exceptions in the test window" 3 "$(jq length <<<"$BODY")"
req GET "/working-hour-exceptions?from=$EXFROM&to=$EXTO&provider_id=$DOC" "$T"
check "filtering by provider includes the location-wide one too" 3 "$(jq length <<<"$BODY")"

req DELETE /working-hour-exceptions/$EX1 "$T"
check "exception removed" 204 $CODE
req GET "/working-hour-exceptions?from=$EXFROM&to=$EXTO" "$T"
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

echo "== appointments: setup"
req POST /appointment-types "$T" '{"name":"Follow-up","default_duration_mins":30,"color":"#3ee26c"}'
check "appointment type for booking" 201 $CODE
AT2=$(j .id)
req POST /locations/$LOC/rooms "$T" '{"name":"Room 2"}'
check "second room created" 201 $CODE
ROOM2=$(j .id)
req POST /providers "$T" '{"kind":"practice","title":"Dr","last_name":"Second"}'; DOC2=$(j .id)
req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Palesa","last_name":"Lefifi"}}}],"guarantor":{"patient":0}}'
PAT=$(j '.patients[0].patient_id')

req POST /roles "$T" '{"name":"Booker","permissions":["diary.view","appointments.book"]}'; BROLE=$(j .id)
req POST /users "" '{"email":"booker@booking.co.za","full_name":"Front Desk","password":"another good password"}'; BUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$BUSER', 'active', now())"
req PUT /members/$BUSER/roles "$T" "{\"role_ids\":[\"$BROLE\"]}"
req POST /auth/login "" "{\"email\":\"booker@booking.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/booker"; BK=$(j .access_token)

req POST /roles "$T" '{"name":"Booker2","permissions":["diary.view","appointments.book"]}'; BROLE2=$(j .id)
req POST /users "" '{"email":"booker2@booking.co.za","full_name":"Other Desk","password":"another good password"}'; BUSER2=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$BUSER2', 'active', now())"
req PUT /members/$BUSER2/roles "$T" "{\"role_ids\":[\"$BROLE2\"]}"
req POST /auth/login "" "{\"email\":\"booker2@booking.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/booker2"; BK2=$(j .access_token)

req POST /roles "$T" '{"name":"Manager","permissions":["diary.view","appointments.book","appointments.manage"]}'; MROLE=$(j .id)
req POST /users "" '{"email":"manager@booking.co.za","full_name":"Senior Desk","password":"another good password"}'; MUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$MUSER', 'active', now())"
req PUT /members/$MUSER/roles "$T" "{\"role_ids\":[\"$MROLE\"]}"
req POST /auth/login "" "{\"email\":\"manager@booking.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/manager"; MG=$(j .access_token)

echo "== free slots"
# $MON is the next Monday from today; $DOC's only remaining shift at $LOC is
# Monday 13:00-17:00 SAST (11:00-15:00 UTC).
req GET "/appointments/free-slots?practitioner_id=$DOC&appointment_type_id=$AT2&from=$MON&to=$MON" "$T"
check "free slots fetched" 200 $CODE
check "eight half-hour slots in the 13:00-17:00 SAST shift" 8 "$(jq length <<<"$BODY")"
check "first slot converted from SAST to UTC" "${MON}T11:00:00Z" "$(j '.[0].starts_at')"
check "slots carry the shift's location" "$LOC" "$(j '.[0].location_id')"

echo "== booking"
req POST /appointments "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"room_id\":\"$ROOM2\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${MON}T11:00:00Z\",\"ends_at\":\"${MON}T11:30:00Z\"}"
check "booking created" 201 $CODE
APT=$(j .id)
check "status starts booked" booked "$(j .status)"
check "patient name shown" "Lefifi" "$(j .patient_last_name)"
check "appointment type colour shown" "#3ee26c" "$(j .appointment_type_color)"

req GET "/appointments/free-slots?practitioner_id=$DOC&appointment_type_id=$AT2&from=$MON&to=$MON" "$T"
check "the booked slot disappears from free slots" 7 "$(jq length <<<"$BODY")"

req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T09:00:00Z\"}"
check "ends_at defaults from the appointment type's duration" 201 $CODE
check "30 minutes later" "${WK2TUE}T09:30:00Z" "$(j .ends_at)"

req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T10:00:00Z\",\"ends_at\":\"${WK2TUE}T09:00:00Z\"}"
check "ends_at before starts_at -> 422" 422 $CODE

req POST /appointments "$T" "{\"patient_id\":\"$($PSQL -tAc 'SELECT gen_random_uuid()')\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T11:00:00Z\",\"ends_at\":\"${WK2TUE}T11:30:00Z\"}"
check "unknown patient -> 404" 404 $CODE
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$EXT\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T11:00:00Z\",\"ends_at\":\"${WK2TUE}T11:30:00Z\"}"
check "external (non-practice) provider can't be booked -> 422" 422 $CODE
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT\",\"starts_at\":\"${WK2TUE}T12:00:00Z\",\"ends_at\":\"${WK2TUE}T12:30:00Z\"}"
check "booking an inactive appointment type -> 422" 422 $CODE
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"room_id\":\"$ROOM\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T13:00:00Z\",\"ends_at\":\"${WK2TUE}T13:30:00Z\"}"
check "booking into an inactive room -> 422" 422 $CODE
req POST /appointments "$V" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2TUE}T14:00:00Z\",\"ends_at\":\"${WK2TUE}T14:30:00Z\"}"
check "viewer without appointments.book can't book -> 403" 403 $CODE

echo "== double booking: the database, not just the service"
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${MON}T11:15:00Z\",\"ends_at\":\"${MON}T11:45:00Z\"}"
check "overlapping practitioner booking -> 409" 409 $CODE
contains "explains the practitioner conflict" "already has an appointment" "$(j .error.message)"
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"room_id\":\"$ROOM2\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${MON}T11:10:00Z\",\"ends_at\":\"${MON}T11:20:00Z\"}"
check "overlapping room booking, different practitioner -> 409" 409 $CODE
contains "explains the room conflict" "room is already booked" "$(j .error.message)"

echo "== overbooking"
req POST /appointments "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${MON}T11:00:00Z\",\"ends_at\":\"${MON}T11:30:00Z\",\"overbook\":true}"
check "booker without appointments.overbook can't overbook -> 403" 403 $CODE
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${MON}T11:00:00Z\",\"ends_at\":\"${MON}T11:30:00Z\",\"overbook\":true}"
check "owner with appointments.overbook can overbook" 201 $CODE
check "overbooked flag set" true "$(j .overbooked)"

echo "== walk-ins"
req POST /appointments/walk-in "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\"}"
check "walk-in created" 201 $CODE
WALKIN=$(j .id)
check "walk-in starts arrived" arrived "$(j .status)"

echo "== listing"
req GET "/appointments?from=${MON}T00:00:00Z&to=${TUE}T00:00:00Z&practitioner_id=$DOC" "$T"
check "list filters by practitioner and date" true "$(jq '[.[].practitioner_id] | all(. == "'"$DOC"'")' <<<"$BODY")"

echo "== status transitions"
req PUT /appointments/$APT/status "$T" '{"status":"confirmed"}'
check "confirmed" confirmed "$(j .status)"
req PUT /appointments/$APT/status "$T" '{"status":"arrived"}'
check "arrived" arrived "$(j .status)"
req PUT /appointments/$APT/status "$T" '{"status":"cancelled"}'
check "cancel without a reason -> 422" 422 $CODE
req PUT /appointments/$APT/status "$T" '{"status":"cancelled","reason":"Patient called to postpone"}'
check "cancelled with a reason" cancelled "$(j .status)"
check "reason recorded" "Patient called to postpone" "$(j .cancel_reason)"
req PUT /appointments/$APT/status "$T" '{"status":"confirmed"}'
check "a final status can't change again -> 409" 409 $CODE

echo "== reschedule (drag to move or resize)"
req PUT /appointments/$WALKIN "$T" "{\"starts_at\":\"${MON}T12:00:00Z\",\"ends_at\":\"${MON}T12:30:00Z\"}"
check "time-only reschedule succeeds" 200 $CODE
check "room stays unset" null "$(j .room_id)"
req PUT /appointments/$WALKIN "$T" "{\"starts_at\":\"${MON}T12:00:00Z\",\"ends_at\":\"${MON}T12:30:00Z\",\"room_id\":\"$ROOM2\"}"
check "room settable on reschedule" "$ROOM2" "$(j .room_id)"
req PUT /appointments/$WALKIN "$T" "{\"starts_at\":\"${MON}T12:00:00Z\",\"ends_at\":\"${MON}T12:30:00Z\",\"room_id\":null}"
check "room explicitly clearable" null "$(j .room_id)"

echo "== booking vs managing others' bookings"
req POST /appointments "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2MON}T11:00:00Z\",\"ends_at\":\"${WK2MON}T11:30:00Z\"}"
check "booker books their own appointment" 201 $CODE
OWNBK=$(j .id)
req PUT /appointments/$OWNBK/status "$BK" '{"status":"confirmed"}'
check "booker can change their own booking" confirmed "$(j .status)"
req PUT /appointments/$OWNBK/status "$BK2" '{"status":"arrived"}'
check "a different booker can't touch someone else's booking -> 403" 403 $CODE
req PUT /appointments/$OWNBK/status "$MG" '{"status":"arrived"}'
check "appointments.manage can touch someone else's booking" arrived "$(j .status)"

echo "== clinical wiring: starting and completing a consultation from an appointment"
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"${WK2MON}T09:00:00Z\",\"ends_at\":\"${WK2MON}T09:30:00Z\"}"
CONSAPT=$(j .id)
req PUT /appointments/$CONSAPT/status "$T" '{"status":"arrived"}'
req POST /patients/$PAT/encounters "$T" "{\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_id\":\"$CONSAPT\"}"
check "consultation started from an appointment" 201 $CODE
ENC2=$(j .id)
check "the encounter links back to the appointment" "$CONSAPT" "$(j .appointment_id)"
req GET /appointments/$CONSAPT "$T"
check "starting the consultation moves it to in_consultation" in_consultation "$(j .status)"
req POST /encounters/$ENC2/complete "$T"
check "consultation completed" completed "$(j .status)"
req GET /appointments/$CONSAPT "$T"
check "completing the encounter completes the appointment too" completed "$(j .status)"

echo "== appointments audit log"
check "booking audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='appointment.booked' AND entity_id='$APT'")"
check "status change audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='appointment.status_changed' AND entity_id='$APT' AND details->>'status'='cancelled'")"
check "appointment audit details carry ids and enum values only, no free text" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log
                  WHERE action LIKE 'appointment.%'
                    AND details::text ~* 'Lefifi|Mokoena|Second|postpone'")"

echo "== appointments isolation"
req GET "/appointments?from=${ISOFROM}T00:00:00Z&to=${ISOTO}T00:00:00Z" "$O"
check "other practice sees no appointments" 0 "$(jq length <<<"$BODY")"

echo "== reminder settings"
req POST /reminder-settings "$V" '{"channel":"sms","lead_minutes":60}'
check "viewer (no booking.manage_settings) can't manage reminder settings -> 403" 403 $CODE
req POST /reminder-settings "$T" '{"channel":"sms","lead_minutes":1440}'
check "sms setting created" 201 $CODE
RS1=$(j .id)
check "channel recorded" sms "$(j .channel)"
req POST /reminder-settings "$T" '{"channel":"whatsapp","lead_minutes":1440}'
check "whatsapp setting created" 201 $CODE
RS2=$(j .id)
req POST /reminder-settings "$T" '{"channel":"sms","lead_minutes":0}'
check "lead_minutes out of range -> 422" 422 $CODE
req POST /reminder-settings "$T" '{"channel":"sms","lead_minutes":1440}'
check "duplicate channel+lead_minutes -> 409" 409 $CODE
req GET /reminder-settings "$T"
check "two settings listed" 2 "$(jq length <<<"$BODY")"
req PUT /reminder-settings/$RS2 "$T" '{"is_active":false}'
check "setting deactivated" false "$(j .is_active)"
req DELETE /reminder-settings/$RS1 "$T"
check "setting deleted" 204 $CODE
req GET /reminder-settings "$T"
check "one setting left" 1 "$(jq length <<<"$BODY")"

echo "== reminders: scheduled, sent, skipped, suppressed for a deceased patient"
req POST /reminder-settings "$T" '{"channel":"sms","lead_minutes":1}'
check "a 1-minute-lead setting for the dispatch tests" 201 $CODE

SOON=$(date -u -d '+5 seconds' +%Y-%m-%dT%H:%M:%SZ)
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"$SOON\"}"
check "booked for the reminder dispatch test" 201 $CODE
RAPT=$(j .id)
check "one reminder scheduled, pending" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$RAPT' AND status='pending'")"
sleep 10
check "the dispatch loop sent it" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$RAPT' AND status='sent'")"

SOON2=$(date -u -d '+40 minutes' +%Y-%m-%dT%H:%M:%SZ)
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"$SOON2\"}"
check "booked for the cancel-suppresses-reminder test" 201 $CODE
CAPT=$(j .id)
req PUT /appointments/$CAPT/status "$T" '{"status":"cancelled","reason":"No longer needed"}'
check "cancelled" cancelled "$(j .status)"
check "its reminder is skipped, not pending" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$CAPT' AND status='skipped'")"
sleep 4
check "a cancelled appointment's reminder is never sent" 0 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$CAPT' AND status='sent'")"

req POST /patient-files "$T" '{"patients":[{"person":{"new":{"first_name":"Late","last_name":"Oneperson"}}}],"guarantor":{"patient":0}}'
DPAT=$(j '.patients[0].patient_id')
SOON3=$(date -u -d '+5 seconds' +%Y-%m-%dT%H:%M:%SZ)
req POST /appointments "$T" "{\"patient_id\":\"$DPAT\",\"practitioner_id\":\"$DOC\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"$SOON3\"}"
check "booked for the deceased-patient suppression test" 201 $CODE
DAPT=$(j .id)
$PSQL -q -c "UPDATE patients SET status = 'inactive', inactive_reason = 'deceased', inactive_at = now() WHERE id = '$DPAT'"
sleep 10
check "a deceased patient's reminder is suppressed at send time, never sent" 0 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$DAPT' AND status='sent'")"
check "it was scheduled before the patient was recorded deceased, so it's still pending" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$DAPT' AND status='pending'")"

LATER=$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)
req POST /appointments "$T" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC2\",\"location_id\":\"$LOC\",\"appointment_type_id\":\"$AT2\",\"starts_at\":\"$LATER\"}"
check "booked for the reschedule test" 201 $CODE
RSAPT=$(j .id)
check "reminder scheduled for the original time" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$RSAPT'")"
LATER2=$(date -u -d '+3 hours' +%Y-%m-%dT%H:%M:%SZ)
LATER2END=$(date -u -d '+3 hours 30 minutes' +%Y-%m-%dT%H:%M:%SZ)
req PUT /appointments/$RSAPT "$T" "{\"starts_at\":\"$LATER2\",\"ends_at\":\"$LATER2END\"}"
check "rescheduled" 200 $CODE
check "still exactly one pending reminder (old one replaced, not duplicated)" 1 "$($PSQL -tAc "SELECT count(*) FROM appointment_reminders WHERE appointment_id='$RSAPT' AND status='pending'")"

check "reminder setting creation audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='reminder_setting.created' AND entity_id='$RS1'")"
check "reminder setting deletion audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='reminder_setting.deleted' AND entity_id='$RS1'")"

echo "== waiting list"
req POST /waiting-list "$V" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\"}"
check "viewer (no appointments.book) can't add to the waiting list -> 403" 403 $CODE
req POST /waiting-list "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\",\"appointment_type_id\":\"$AT2\",\"notes\":\"Prefers mornings\"}"
check "waiting list entry created" 201 $CODE
WL1=$(j .id)
check "patient name shown" "Lefifi" "$(j .patient_last_name)"
req POST /waiting-list "$BK" "{\"patient_id\":\"$PAT\",\"practitioner_id\":\"$DOC\"}"
check "a second entry, for any appointment type" 201 $CODE
req POST /waiting-list "$BK" "{\"patient_id\":\"$($PSQL -tAc 'SELECT gen_random_uuid()')\",\"practitioner_id\":\"$DOC\"}"
check "unknown patient -> 404" 404 $CODE

req GET /waiting-list "$T"
check "waiting list has two entries" 2 "$(jq length <<<"$BODY")"

req GET "/waiting-list/matches?practitioner_id=$DOC&appointment_type_id=$AT2" "$T"
check "both entries match this practitioner and type (one exact, one any-type)" 2 "$(jq length <<<"$BODY")"
req GET "/waiting-list/matches?practitioner_id=$DOC&appointment_type_id=$AT" "$T"
check "the type-specific entry doesn't match a different type" 1 "$(jq length <<<"$BODY")"
req GET "/waiting-list/matches?practitioner_id=$DOC2" "$T"
check "no matches for a different practitioner" 0 "$(jq length <<<"$BODY")"

req DELETE /waiting-list/$WL1 "$V"
check "viewer can't remove a waiting list entry -> 403" 403 $CODE
req DELETE /waiting-list/$WL1 "$BK"
check "removed" 204 $CODE
req GET /waiting-list "$T"
check "one entry left" 1 "$(jq length <<<"$BODY")"

check "waiting list addition audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='waiting_list.added' AND entity_id='$WL1'")"
check "waiting list removal audited" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='waiting_list.removed' AND entity_id='$WL1'")"
check "waiting list audit carries no patient name" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action LIKE 'waiting_list.%' AND details::text ~* 'Lefifi'")"

echo "== reminders/waiting-list isolation"
req GET /reminder-settings "$O"
check "other practice sees no reminder settings" 0 "$(jq length <<<"$BODY")"
req GET /waiting-list "$O"
check "other practice sees no waiting list entries" 0 "$(jq length <<<"$BODY")"

summary
