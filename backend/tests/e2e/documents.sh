#!/usr/bin/env bash
# Patient documents e2e: upload (real content-type sniffing, size limits),
# listing, signed downloads, soft delete, permissions, audit log, isolation.
# Needs MinIO (or any S3-compatible store) reachable at the configured
# S3_ENDPOINT: `docker compose up -d minio` from the repo root.
. "$(dirname "$0")/lib.sh" "$@"

j() { jq -r "$1" <<<"$BODY"; }

# multipart upload -> sets CODE, BODY (like req(), but req() only does JSON).
upload() { # path token doc_type note file_path content_type
  local p=$1 t=$2 doc_type=$3 note=$4 file=$5 ctype=$6
  local args=(-s -o "$J/body" -w '%{http_code}' -X POST "$B$p" -H "authorization: Bearer $t"
    --form-string "doc_type=$doc_type")
  [[ -n $note ]] && args+=(--form-string "note=$note")
  args+=(-F "file=@$file;type=$ctype")
  CODE=$(curl "${args[@]}"); BODY=$(cat "$J/body")
}

echo "== setup"
req POST /users "" '{"email":"owner@docs.co.za","full_name":"Dr Owner","password":"a very good password"}'
req POST /auth/login "" '{"email":"owner@docs.co.za","password":"a very good password"}' "$J/owner"
T=$(j .access_token)
req POST /tenants "$T" '{"name":"Docs Clinic","slug":"docs-clinic"}'; P=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$P\"}" "$J/owner"; T=$(j .access_token)
req POST /persons "$T" '{"first_name":"Palesa","last_name":"Files"}'; PERSON1=$(j .id)

# A viewer who can see but not touch documents.
req POST /roles "$T" '{"name":"Viewer","permissions":["patients.view","documents.view"]}'; VROLE=$(j .id)
req POST /users "" '{"email":"viewer@docs.co.za","full_name":"Doc Viewer","password":"another good password"}'; VUSER=$(j .id)
$PSQL -q -c "INSERT INTO memberships (tenant_id, user_id, status, joined_at) VALUES ('$P', '$VUSER', 'active', now())"
req PUT /members/$VUSER/roles "$T" "{\"role_ids\":[\"$VROLE\"]}"
req POST /auth/login "" "{\"email\":\"viewer@docs.co.za\",\"password\":\"another good password\",\"tenant_id\":\"$P\"}" "$J/viewer"; V=$(j .access_token)

printf '%%PDF-1.4\n%%fake pdf for e2e tests\n' > "$J/id.pdf"
echo "just plain text, not really a pdf" > "$J/fake.pdf"

echo "== upload"
upload "/persons/$PERSON1/documents" "$T" id_document "Certified copy" "$J/id.pdf" "application/pdf"
check "upload succeeds" 201 $CODE
DOC1=$(j .id)
check "doc_type recorded" id_document "$(j .doc_type)"
check "content-type is sniffed, not trusted from the request" application/pdf "$(j .content_type)"
check "original filename kept" id.pdf "$(j .original_filename)"
check "note kept" "Certified copy" "$(j .note)"
check "size recorded" "$(stat -c%s "$J/id.pdf" 2>/dev/null || stat -f%z "$J/id.pdf")" "$(j .size_bytes)"

upload "/persons/$PERSON1/documents" "$T" id_document "" "$J/fake.pdf" "application/pdf"
check "a non-PDF claiming to be one -> 422 (sniffed, not trusted)" 422 $CODE
contains "explains why" "PDF, JPEG, PNG or WEBP" "$(j .error.message)"

upload "/persons/$PERSON1/documents" "$T" x_ray "" "$J/id.pdf" "application/pdf"
check "unknown document type -> 422" 422 $CODE

upload "/persons/$PERSON1/documents" "$V" id_document "" "$J/id.pdf" "application/pdf"
check "viewer (no documents.manage) can't upload -> 403" 403 $CODE

echo "== listing"
req GET /persons/$PERSON1/documents "$T"
check "one active document" 1 "$(jq length <<<"$BODY")"
req GET /persons/$PERSON1/documents "$V"
check "viewer can list" 1 "$(jq length <<<"$BODY")"

echo "== download"
req GET /documents/$DOC1/download "$T"
check "download link issued" 200 $CODE
URL=$(j .url)
check "link expires" 300 "$(j .expires_in_secs)"
DOWNLOADED=$(curl -s "$URL")
ORIGINAL=$(cat "$J/id.pdf")
check "the signed link serves the exact bytes uploaded" "$ORIGINAL" "$DOWNLOADED"

req GET /documents/$DOC1/download "$V"
check "viewer can get a download link too" 200 $CODE

echo "== delete (soft)"
NONEXISTENT=$($PSQL -tAc "SELECT gen_random_uuid()")
req DELETE /documents/$NONEXISTENT "$T"; check "deleting an unknown document -> 404" 404 $CODE
req DELETE /documents/$DOC1 "$V"; check "viewer can't delete -> 403" 403 $CODE
req DELETE /documents/$DOC1 "$T"; check "owner deletes" 204 $CODE
req GET /persons/$PERSON1/documents "$T"
check "deleted document no longer listed" 0 "$(jq length <<<"$BODY")"
req GET /documents/$DOC1/download "$T"
check "can't get a link for a deleted document -> 404" 404 $CODE
check "the row stays (nothing deleted)" 1 "$($PSQL -tAc "SELECT count(*) FROM documents WHERE id = '$DOC1'")"
check "status recorded as deleted" deleted "$($PSQL -tAc "SELECT status FROM documents WHERE id = '$DOC1'")"
req DELETE /documents/$DOC1 "$T"; check "deleting an already-deleted document -> 404" 404 $CODE

echo "== audit log"
check "upload recorded" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='document.uploaded' AND entity_id='$DOC1'")"
check "delete recorded" 1 "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action='document.deleted' AND entity_id='$DOC1'")"
check "audit details carry ids, not the filename or a name" 0 \
  "$($PSQL -tAc "SELECT count(*) FROM audit_log WHERE action LIKE 'document.%' AND details::text ~* 'Palesa|Files|id\\.pdf'")"

echo "== merge moves documents too"
req POST /persons "$T" '{"first_name":"Palesa","last_name":"Dupe"}'; PERSON2=$(j .id)
upload "/persons/$PERSON2/documents" "$T" id_document "" "$J/id.pdf" "application/pdf"
DOC2=$(j .id)
req POST /persons/merge "$T" "{\"keep_person_id\":\"$PERSON1\",\"merge_person_ids\":[\"$PERSON2\"],\"fields\":{\"first_name\":\"Palesa\",\"last_name\":\"Files\"}}"
check "merge succeeds" 200 $CODE
req GET /persons/$PERSON1/documents "$T"
check "the merged person's document now shows under the kept record" "$DOC2" "$(j '.[0].id')"

echo "== isolation"
req POST /users "" '{"email":"other@docs.co.za","full_name":"Dr Other","password":"another good password"}'
req POST /auth/login "" '{"email":"other@docs.co.za","password":"another good password"}' "$J/other"; O=$(j .access_token)
req POST /tenants "$O" '{"name":"Other Clinic","slug":"other-clinic"}'; Q=$(j .id)
req POST /auth/switch-practice "" "{\"tenant_id\":\"$Q\"}" "$J/other"; O=$(j .access_token)
req GET /persons/$PERSON1/documents "$O"
check "other practice can't list this person's documents -> 404" 404 $CODE
req GET /documents/$DOC2/download "$O"
check "other practice can't get a download link -> 404" 404 $CODE

summary
